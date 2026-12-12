/**
 * The Search Worker's request handler: `POST /api/search` with `{"q": "jazz tonight"}`
 * (or `GET /api/search?q=...`). Gemini turns the phrase into a structured query; if it fails,
 * is too slow or has no key, the rule-based parser in `src/lib/search.ts` does it instead.
 *
 * Alongside, the phrase is embedded and compared with the vector index of the events the build
 * wrote (`src/lib/embed.ts`), and the answer lists every event by closeness in `similar`. The
 * filters and that list are independent: either can be missing.
 *
 * Plain Request in, Response out, so it runs on Cloudflare Workers and under Node.
 */
import type { TbilisiEvent } from '../src/data/events.ts';
import { embedBatch, queryText, similarities, type VectorIndex } from '../src/lib/embed.ts';
import { normalize, parseQuery, searchRelaxed, type ChipKind, type ParsedQuery } from '../src/lib/search.ts';
import { askGemini, DEFAULT_TIMEOUT_MS, GeminiError, MAX_PHRASE_LENGTH, type GeminiOptions } from './gemini.ts';
import { toParsedQuery, type StructuredQuery } from './structured-query.ts';

export interface SearchDeps {
  /** The events and the clock to search them on. Called per request, so a store can cache or refresh. */
  load: () => Promise<{ events: TbilisiEvent[]; now: Date }>;
  /** Without a key every search uses the rule-based parser. */
  gemini?: Pick<GeminiOptions, 'apiKey' | 'model' | 'timeoutMs' | 'fetch'>;
  /** Without it there is no `similar` list. */
  semantic?: {
    apiKey: string;
    /** The event vectors, or null if they can't be read. */
    index: () => Promise<VectorIndex | null>;
    fetch?: typeof fetch;
    timeoutMs?: number;
  };
  /** Asked before a request that would call Gemini; false answers without it. Cached phrases don't ask. */
  allow?: (req: Request) => Promise<boolean>;
  vectorCache?: PhraseCache<number[]>;
  /** Browser origin allowed to call this Worker; omit for same-origin only. */
  allowedOrigin?: string;
  cache?: PhraseCache;
  log?: (message: string) => void;
}

export interface SearchResponse {
  /** Which parser produced the filters. */
  source: 'gemini' | 'rules';
  relaxed: boolean;
  /** Filter kinds dropped to find any result, when the full query matched nothing. */
  dropped: ChipKind[];
  chips: { kind: string; label: string }[];
  /** What Gemini understood (only when `source` is 'gemini'). The site rebuilds the filters from it, so it can drop one without asking again. */
  structured?: StructuredQuery;
  results: { id: string; score: number }[];
  /**
   * Every event in the vector index with its cosine similarity to the phrase, closest first. All of
   * them, not a top few, because the page filters by date, price and district afterwards. Absent
   * when the phrase is empty or could not be embedded.
   */
  similar?: [id: string, score: number][];
}

/**
 * Remembers what Gemini made of a phrase: its filters (the dates stay unresolved so the entry never
 * goes stale) or its vector.
 */
export class PhraseCache<T = StructuredQuery> {
  private entries = new Map<string, { value: T; expires: number }>();
  private max: number;
  private ttlMs: number;

  constructor(max = 500, ttlMs = 60 * 60_000) {
    this.max = max;
    this.ttlMs = ttlMs;
  }

  static key(phrase: string): string {
    return normalize(phrase).replace(/\s+/g, ' ').trim();
  }

  get(phrase: string, now = Date.now()): T | undefined {
    const key = PhraseCache.key(phrase);
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    if (hit.expires <= now) {
      this.entries.delete(key);
      return undefined;
    }
    // Re-insert so the least recently used entry is always first.
    this.entries.delete(key);
    this.entries.set(key, hit);
    return hit.value;
  }

  set(phrase: string, value: T, now = Date.now()): void {
    const key = PhraseCache.key(phrase);
    this.entries.delete(key);
    this.entries.set(key, { value, expires: now + this.ttlMs });
    if (this.entries.size > this.max) this.entries.delete(this.entries.keys().next().value!);
  }

  get size(): number {
    return this.entries.size;
  }
}

const MAX_BODY_BYTES = 2048;

export function createSearchHandler(deps: SearchDeps): (req: Request) => Promise<Response> {
  const cache = deps.cache ?? new PhraseCache();
  const vectorCache = deps.vectorCache ?? new PhraseCache<number[]>();
  const log = deps.log ?? (() => {});

  const corsHeaders: Record<string, string> = deps.allowedOrigin
    ? { 'access-control-allow-origin': deps.allowedOrigin, vary: 'origin' }
    : {};

  const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...corsHeaders, ...extra },
    });

  async function toSimilar(phrase: string, mayAsk: boolean): Promise<SearchResponse['similar']> {
    const semantic = deps.semantic;
    if (!semantic || !phrase.trim()) return undefined;
    try {
      const index = await semantic.index();
      if (!index?.ids.length) return undefined;
      let vector = vectorCache.get(phrase);
      if (!vector) {
        if (!mayAsk) return undefined;
        // No retries: someone is waiting, and words still match without this.
        [vector] = await embedBatch([queryText(phrase.trim())], {
          apiKey: semantic.apiKey,
          fetch: semantic.fetch,
          timeoutMs: semantic.timeoutMs ?? DEFAULT_TIMEOUT_MS,
          retryDelaysMs: [],
        });
        vectorCache.set(phrase, vector!);
      }
      return similarities(index, vector!)
        .sort((a, b) => b.score - a.score)
        .map(({ id, score }) => [id, Math.round(score * 1e4) / 1e4]);
    } catch (err) {
      log(`no semantic results: ${err instanceof Error ? err.message : 'unexpected error'}`);
      return undefined;
    }
  }

  async function toQuery(
    phrase: string,
    now: Date,
    mayAsk: boolean,
  ): Promise<{ query: ParsedQuery; source: SearchResponse['source']; structured?: StructuredQuery }> {
    if (deps.gemini?.apiKey && phrase.trim()) {
      try {
        let structured = cache.get(phrase);
        if (!structured && !mayAsk) return { query: parseQuery(phrase, now), source: 'rules' };
        if (!structured) {
          structured = await askGemini(phrase, { ...deps.gemini, apiKey: deps.gemini.apiKey });
          cache.set(phrase, structured);
        }
        return { query: toParsedQuery(phrase, structured, now), source: 'gemini', structured };
      } catch (err) {
        log(`gemini failed, using rules: ${err instanceof GeminiError ? err.message : 'unexpected error'}`);
      }
    }
    return { query: parseQuery(phrase, now), source: 'rules' };
  }

  return async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname !== '/api/search') return json({ error: 'not found' }, 404);

    if (req.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: { ...corsHeaders, 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' },
      });
    }
    if (req.method !== 'GET' && req.method !== 'POST') return json({ error: 'method not allowed' }, 405, { allow: 'GET, POST, OPTIONS' });

    let phrase: unknown;
    if (req.method === 'GET') {
      phrase = url.searchParams.get('q') ?? '';
    } else {
      const text = await req.text();
      if (text.length > MAX_BODY_BYTES) return json({ error: 'request too large' }, 413);
      try {
        phrase = (JSON.parse(text) as { q?: unknown } | null)?.q;
      } catch {
        return json({ error: 'body must be JSON like {"q": "jazz tonight"}' }, 400);
      }
    }
    if (typeof phrase !== 'string') return json({ error: '"q" must be a string' }, 400);
    phrase = phrase.slice(0, MAX_PHRASE_LENGTH);

    const { events, now } = await deps.load();
    const text = phrase as string;
    const needsGemini =
      text.trim() !== '' && ((deps.gemini?.apiKey && !cache.get(text)) || (deps.semantic && !vectorCache.get(text)));
    const mayAsk = needsGemini && deps.allow ? await deps.allow(req) : true;
    if (!mayAsk) log('over the rate limit: answering without Gemini');
    const [{ query, source, structured }, similar] = await Promise.all([toQuery(text, now, mayAsk), toSimilar(text, mayAsk)]);
    const { results, relaxed, dropped } = searchRelaxed(events, query, now);
    const body: SearchResponse = {
      source,
      relaxed,
      dropped,
      chips: query.chips.map((c) => ({ kind: c.kind, label: c.label })),
      ...(structured ? { structured } : {}),
      results: results.map((r) => ({ id: r.event.id, score: Math.round(r.score * 100) / 100 })),
      ...(similar ? { similar } : {}),
    };
    return json(body);
  };
}
