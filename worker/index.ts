/**
 * Cloudflare Worker entry. It searches the fixtures against the mock clock the site uses, unless
 * given another `feed` (the Node dev server passes the Postgres one). Reading Postgres from a
 * Worker (Hyperdrive) is not built yet.
 */
import { loadFeed, type Feed } from '../src/data/feed.ts';
import { decodeIndex, type VectorIndex } from '../src/lib/embed.ts';
import { createEventsHandler, type DataPoint } from './events.ts';
import { createSearchHandler, PhraseCache } from './handler.ts';
import { createSubmitHandler } from './submit.ts';

export interface Env {
  /** The static site; the build's `/vectors.bin` is read from it. */
  ASSETS?: { fetch: (req: Request) => Promise<Response> };
  /** Caps the searches per visitor that may call Gemini (`ratelimits` in wrangler.jsonc). */
  SEARCH_LIMITER?: { limit: (options: { key: string }) => Promise<{ success: boolean }> };
  /** Workers Analytics Engine, for the site's events (`analytics_engine_datasets` in wrangler.jsonc). */
  EVENTS?: { writeDataPoint: (point: DataPoint) => void };
  /** Caps the event batches per visitor. */
  EVENTS_LIMITER?: { limit: (options: { key: string }) => Promise<{ success: boolean }> };
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  /** Milliseconds to wait for Gemini before using the rule-based parser. */
  GEMINI_TIMEOUT_MS?: string;
  /** The site's origin, for CORS, such as https://example.com. */
  ALLOWED_ORIGIN?: string;
  /** Sanity project and dataset that receive submitted events (default: this site's). */
  SANITY_PROJECT_ID?: string;
  SANITY_DATASET?: string;
  /** Secret. A token that can create documents (role "Editor"). Without it `/api/submit` answers 503. */
  SANITY_WRITE_TOKEN?: string;
}

// Kept across requests while this isolate lives.
const cache = new PhraseCache();
const vectorCache = new PhraseCache<number[]>();
let vectors: Promise<VectorIndex | null> | undefined;

/** Reads the index from the site's files once; a failed read is tried again on the next search. */
export function assetIndex(assets: NonNullable<Env['ASSETS']>): () => Promise<VectorIndex | null> {
  return () =>
    (vectors ??= (async () => {
      // The binding ignores the host; only the path picks the file.
      const res = await assets.fetch(new Request('https://assets.local/vectors.bin'));
      const index = res.ok ? decodeIndex(await res.arrayBuffer()) : null;
      if (!index) throw new Error('vectors.bin is missing or unreadable');
      return index;
    })().catch((err: unknown) => {
      vectors = undefined;
      console.warn(err instanceof Error ? err.message : err);
      return null;
    }));
}

export function handlerFor(
  env: Env,
  feed: () => Promise<Feed> = () => loadFeed({}),
  index = env.ASSETS && assetIndex(env.ASSETS),
) {
  const timeout = Number(env.GEMINI_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(timeout) && timeout > 0 ? timeout : undefined;
  const limiter = env.SEARCH_LIMITER;
  return createSearchHandler({
    load: async () => {
      const f = await feed();
      // Fixtures keep their fixed clock; live data is searched against the real one.
      return { events: f.events, now: f.live ? new Date() : new Date(f.now) };
    },
    gemini: env.GEMINI_API_KEY
      ? {
          apiKey: env.GEMINI_API_KEY,
          model: env.GEMINI_MODEL,
          timeoutMs,
        }
      : undefined,
    semantic: env.GEMINI_API_KEY && index ? { apiKey: env.GEMINI_API_KEY, index, timeoutMs } : undefined,
    allow: limiter
      ? async (req) => (await limiter.limit({ key: req.headers.get('cf-connecting-ip') ?? 'unknown' })).success
      : undefined,
    vectorCache,
    allowedOrigin: env.ALLOWED_ORIGIN,
    cache,
    log: (m) => console.warn(m),
  });
}

export function submitHandlerFor(env: Env) {
  return createSubmitHandler({
    sanity: env.SANITY_WRITE_TOKEN
      ? { projectId: env.SANITY_PROJECT_ID || 'fvep8sfk', dataset: env.SANITY_DATASET || 'production', token: env.SANITY_WRITE_TOKEN }
      : undefined,
    allowedOrigin: env.ALLOWED_ORIGIN,
    log: (m) => console.warn(m),
  });
}

export function eventsHandlerFor(env: Env) {
  const limiter = env.EVENTS_LIMITER;
  return createEventsHandler({
    dataset: env.EVENTS,
    allow: limiter
      ? async (req) => (await limiter.limit({ key: req.headers.get('cf-connecting-ip') ?? 'unknown' })).success
      : undefined,
    allowedOrigin: env.ALLOWED_ORIGIN,
  });
}

/** Routes by path: `/api/submit` stores a proposed event, `/api/events` records analytics, everything else is search. */
export function routerFor(env: Env, feed?: () => Promise<Feed>, index?: () => Promise<VectorIndex | null>) {
  const search = handlerFor(env, feed, index);
  const submit = submitHandlerFor(env);
  const events = eventsHandlerFor(env);
  return (req: Request) => {
    const { pathname } = new URL(req.url);
    if (pathname === '/api/submit') return submit(req);
    return pathname === '/api/events' ? events(req) : search(req);
  };
}

export default {
  fetch: (req: Request, env: Env) => routerFor(env)(req),
};
