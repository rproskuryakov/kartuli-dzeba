/**
 * Phase 0 experiment for semantic search: does ranking by embedding similarity find events that
 * today's search misses? Events come from the last live build (dist/index.html).
 *
 *   node --env-file=.env scripts/eval-semantic.ts run     # embed, search, write the pool to label
 *   node scripts/eval-semantic.ts report                  # score the systems against labels.json
 *   node --env-file=.env scripts/eval-semantic.ts names   # searches for an artist, venue or title
 *
 * Everything fetched from Gemini is cached in .cache/semantic/, so a rerun resumes.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { TbilisiEvent } from '../src/data/events.ts';
import { decodeIndex, docText, encodeIndex, quantize, queryText, similarities } from '../src/lib/embed.ts';
import { fromParsed, runRelaxed } from '../src/lib/filters.ts';
import { withSimilar } from '../src/lib/semantic.ts';
import { parseQuery, searchEvents, searchRelaxed, type ParsedQuery } from '../src/lib/search.ts';
import { askGemini } from '../worker/gemini.ts';
import { toParsedQuery } from '../worker/structured-query.ts';

const MODEL = 'gemini-embedding-2';
const DIMS = 768;
const TOP = 8;
const DIR = '.cache/semantic';
mkdirSync(DIR, { recursive: true });

const load = <T>(path: string, fallback: T): T => (existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as T) : fallback);
const save = (path: string, value: unknown) => writeFileSync(path, JSON.stringify(value));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const html = readFileSync('dist/index.html', 'utf8');
const feed = JSON.parse(/id="feed-data"[^>]*>(.*?)<\/script>/s.exec(html)![1]!) as { now: string; live: boolean; events: TbilisiEvent[] };
if (!feed.live) throw new Error('dist/ holds fixtures; build with EVENTS_SOURCE=postgres first');
const events = feed.events.map((e) => ({ ...e, tags: e.tags ?? [], description: e.description ?? '', categories: e.categories ?? [] }));
const now = new Date(feed.now);
const queries = JSON.parse(readFileSync('scripts/semantic-eval/queries.json', 'utf8')) as string[];

const keyOf = (text: string) => createHash('sha1').update(text).digest('hex');

const vectorPath = (dims: number) => `${DIR}/vectors-${MODEL}-${dims}.json`;
const stores: Record<number, Record<string, number[]>> = {};
const store = (dims: number) => (stores[dims] ??= load<Record<string, number[]>>(vectorPath(dims), {}));
const vectors = store(DIMS);

async function embed(texts: string[], dims = DIMS): Promise<void> {
  const vectors = store(dims);
  const missing = [...new Set(texts)].filter((t) => !vectors[keyOf(t)]);
  console.log(`embedding ${missing.length} texts (${texts.length - missing.length} cached)`);
  for (let i = 0; i < missing.length; i += 50) {
    const batch = missing.slice(i, i + 50);
    for (let attempt = 1; ; attempt++) {
      const res: Response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:batchEmbedContents`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY! },
        body: JSON.stringify({
          requests: batch.map((text) => ({ model: `models/${MODEL}`, content: { parts: [{ text }] }, outputDimensionality: dims })),
        }),
        signal: AbortSignal.timeout(120_000),
      }).catch((err: Error) => new Response(err.message, { status: 599 })); // a dropped connection: retried below
      if (res.ok) {
        const body = (await res.json()) as { embeddings: { values: number[] }[] };
        body.embeddings.forEach((v, j) => {
          if (v.values.length !== dims) throw new Error(`got ${v.values.length} dimensions`);
          const norm = Math.hypot(...v.values);
          vectors[keyOf(batch[j]!)] = v.values.map((x) => Math.round((x / norm) * 1e5) / 1e5);
        });
        save(vectorPath(dims), vectors);
        break;
      }
      const message = (await res.text()).slice(0, 600);
      if ((res.status !== 429 && res.status < 500) || attempt >= 8) throw new Error(`HTTP ${res.status}: ${message}`);
      console.log(`  HTTP ${res.status}, waiting 30 s (${i}/${missing.length} done)`);
      if (attempt === 1) console.log(`  ${message}`);
      await sleep(30_000);
    }
    if ((i / 50) % 5 === 0) console.log(`  ${Math.min(i + 50, missing.length)}/${missing.length}`);
  }
}

const dot = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + x * b[i]!, 0);

/**
 * A vector stored as int8 (scaled so the largest value is 127) unless `int8` is false. Ranking
 * is by cosine, so the scale and the query's length don't matter.
 */
function packed(v: number[], int8: boolean): number[] {
  const scale = int8 ? 127 / Math.max(...v.map(Math.abs)) : 1;
  const out = int8 ? v.map((x) => Math.round(x * scale)) : v;
  const norm = Math.hypot(...out);
  return out.map((x) => x / norm);
}

/** Compression variants, ranked by similarity alone so keyword hits don't hide the differences. */
const FORMATS: [name: string, dims: number, int8: boolean][] = [
  ['768-float', 768, false],
  ['768-int8', 768, true],
  ['384-int8', 384, true],
];

async function structured(phrase: string) {
  const path = `${DIR}/structured.json`;
  const cache = load<Record<string, Awaited<ReturnType<typeof askGemini>>>>(path, {});
  for (let attempt = 1; !cache[phrase]; attempt++) {
    await sleep(4500);
    try {
      cache[phrase] = await askGemini(phrase, { apiKey: process.env.GEMINI_API_KEY!, model: process.env.GEMINI_MODEL, timeoutMs: 15_000 });
      save(path, cache);
    } catch (err) {
      if (attempt >= 4) throw err;
      await sleep(30_000);
    }
  }
  return cache[phrase]!;
}

interface Hit { id: string; sim?: number }
type Run = Record<string, Record<string, Hit[]>>;

/** The events without everything but their title and venue (and district, for that filter). */
const namesOnly = events.map((e) => ({ ...e, description: '', categories: [] }));

/** Every system's top results for each query. */
async function rank(queries: string[]): Promise<Run> {
  await embed(events.map(docText));
  const parsed: Record<string, { rules: ParsedQuery; gemini: ParsedQuery; words: string }> = {};
  for (const q of queries) {
    const rules = parseQuery(q, now);
    const s = await structured(q);
    parsed[q] = { rules, gemini: toParsedQuery(q, s, now), words: rules.terms.map((t) => t.word).join(' ') };
  }
  await embed(queries.flatMap((q) => [queryText(q), ...(parsed[q]!.words ? [queryText(parsed[q]!.words)] : [])]));

  for (const dims of new Set(FORMATS.map((f) => f[1]))) {
    await embed([...events.map(docText), ...queries.map(queryText)], dims);
  }

  const index = decodeIndex(encodeIndex(events.map((e) => ({ id: e.id, vector: quantize(vectors[keyOf(docText(e))]!) }))).buffer)!;
  const known = new Set(events.map((e) => e.id));
  /** What the page shows once the Worker has answered. */
  const shipped = (q: string, rules: ParsedQuery, gemini: ParsedQuery): Hit[] => {
    const similar = similarities(index, vectors[keyOf(queryText(q))]!)
      .sort((a, b) => b.score - a.score)
      .map(({ id, score }): [string, number] => [id, score]);
    const parsed = withSimilar(gemini, rules, similar, (id) => known.has(id));
    return runRelaxed(events, fromParsed(parsed, now), now).results.map((r) => ({ id: r.event.id }));
  };

  const out: Run = {};
  for (const q of queries) {
    const { rules, gemini, words } = parsed[q]!;
    const current = (query: ParsedQuery) => searchRelaxed(events, query, now).results.map((r) => ({ id: r.event.id }));
    // Hybrid: events matching every word first, then the rest of the filtered events by similarity.
    const hybrid = (text: string): Hit[] => {
      if (!text) return current(gemini);
      const vector = vectors[keyOf(queryText(text))]!;
      const sim = (e: TbilisiEvent) => dot(vector, vectors[keyOf(docText(e))]!);
      const keyword = gemini.terms.length ? searchEvents(events, gemini, now) : { results: [], relaxed: false };
      const first = keyword.relaxed ? [] : keyword.results.map((r) => r.event);
      const taken = new Set(first.map((e) => e.id));
      const rest = searchEvents(events, { ...gemini, terms: [] }, now).results
        .map((r) => r.event)
        .filter((e) => !taken.has(e.id))
        .sort((a, b) => sim(b) - sim(a));
      return [...first, ...rest].map((e) => ({ id: e.id, sim: sim(e) }));
    };
    const filtered = searchEvents(events, { ...gemini, terms: [] }, now).results.map((r) => r.event);
    const byFormat = FORMATS.map(([name, dims, int8]) => {
      const query = packed(store(dims)[keyOf(queryText(q))]!, false);
      const scored = filtered.map((e) => ({ id: e.id, sim: dot(query, packed(store(dims)[keyOf(docText(e))]!, int8)) }));
      return [name, scored.sort((a, b) => b.sim - a.sim)] as const;
    });
    // The same ranking, but the model's category guess doesn't hide anything.
    const open = searchEvents(events, { ...gemini, categories: [], terms: [] }, now).results.map((r) => r.event);
    const query768 = packed(vectors[keyOf(queryText(q))]!, false);
    const noCategory = open
      .map((e) => ({ id: e.id, sim: dot(query768, packed(vectors[keyOf(docText(e))]!, true)) }))
      .sort((a, b) => b.sim - a.sim);
    // Reciprocal rank fusion of the word matches and the similarity ranking, neither filtered by category.
    const byWords = gemini.terms.length
      ? searchEvents(events, { ...gemini, categories: [] }, now).results.map((r) => ({ id: r.event.id }))
      : [];
    const fused = new Map<string, number>();
    for (const list of [byWords, noCategory]) {
      list.forEach((h, rank) => fused.set(h.id, (fused.get(h.id) ?? 0) + 1 / (60 + rank + 1)));
    }
    // Events whose title or venue has every searched word come first, then the rest by similarity.
    const byName = gemini.terms.length
      ? searchEvents(namesOnly, { ...gemini, categories: [], terms: gemini.terms.map(({ word, variants }) => ({ word, variants })) }, now)
      : undefined;
    const named = byName && !byName.relaxed ? byName.results.map((r) => ({ id: r.event.id })) : [];
    const pinned = new Set(named.map((h) => h.id));
    out[q] = {
      shipped: shipped(q, rules, gemini),
      'names-first': [...named, ...noCategory.filter((h) => !pinned.has(h.id))],
      'rrf-no-category': [...fused].sort((a, b) => b[1] - a[1]).map(([id]) => ({ id })),
      'int8-no-category': noCategory,
      ...Object.fromEntries(byFormat),
      rules: current(rules),
      gemini: current(gemini),
      'hybrid-phrase': hybrid(q),
      'hybrid-words': hybrid(words),
    };
    for (const name of Object.keys(out[q]!)) out[q]![name] = out[q]![name]!.slice(0, TOP);
  }
  return out;
}

async function run() {
  const out = await rank(queries);
  save(`${DIR}/run.json`, out);

  // The pool to judge: every system's top results, in an order that doesn't say who found what.
  const byId = new Map(events.map((e) => [e.id, e]));
  let pool = '';
  queries.forEach((q, i) => {
    const ids = [...new Set(Object.values(out[q]!).flat().map((h) => h.id))].sort((a, b) => keyOf(q + a).localeCompare(keyOf(q + b)));
    pool += `\n## ${i} ${q}\n`;
    ids.forEach((id, n) => {
      const e = byId.get(id)!;
      pool += `${n} ${e.title.slice(0, 70)} | ${e.categories.join(',')} | ${e.venue.slice(0, 30)} | ${e.description.replace(/\s+/g, ' ').slice(0, 90)}\n`;
    });
  });
  writeFileSync(`${DIR}/pool.txt`, pool);
  console.log(`${queries.length} queries; pool in ${DIR}/pool.txt`);
}

/** How much of the full-precision top results each smaller format keeps. Needs no labels. */
function overlap(out: Run) {
  const rows = FORMATS.slice(1).map(([name, dims]) => {
    const shares = queries.filter((q) => out[q]!['768-float']!.length).map((q) => {
      const full = new Set(out[q]!['768-float']!.map((h) => h.id));
      return out[q]![name]!.filter((h) => full.has(h.id)).length / Math.max(full.size, 1);
    });
    return {
      format: name,
      'bytes per event': dims,
      [`same as 768-float in top ${TOP}`]: +(shares.reduce((a, b) => a + b, 0) / shares.length).toFixed(3),
      'worst query': +Math.min(...shares).toFixed(2),
    };
  });
  console.table(rows);
}

/** labels.json: for each query index, the ids of the events judged relevant (for the build it was run on). */
function report() {
  const out = load<Run>(`${DIR}/run.json`, {});
  const labels = load<Record<string, string[]>>('scripts/semantic-eval/labels.json', {});
  const systems = Object.keys(out[queries[0]!]!);
  overlap(out);
  const groups: [string, (q: string) => boolean][] = [
    ['all', () => true],
    ['English', (q) => !/[ა-ჿЀ-ӿ]/u.test(q)],
    ['Georgian', (q) => /[ა-ჿ]/u.test(q)],
    ['Russian', (q) => /[Ѐ-ӿ]/u.test(q)],
  ];
  for (const [group, has] of groups) {
    const rows = systems.map((system) => {
      let relevant = 0, shown = 0, recall = 0, judged = 0, empty = 0, n = 0;
      queries.forEach((q, i) => {
        if (!has(q)) return;
        n++;
        const good = new Set(labels[i] ?? []);
        const hits = out[q]![system]!.filter((h) => good.has(h.id)).length;
        relevant += hits;
        shown += out[q]![system]!.length;
        if (good.size) { recall += hits / Math.min(good.size, TOP); judged++; }
        if (!hits) empty++;
      });
      return { system, [`relevant in top ${TOP} (avg)`]: +(relevant / n).toFixed(2), precision: +(relevant / Math.max(shown, 1)).toFixed(2), recall: +(recall / Math.max(judged, 1)).toFixed(2), 'queries with nothing relevant': `${empty}/${n}` };
    });
    console.log(`\n${group}`);
    console.table(rows);
  }
}

/**
 * Searches for an artist, venue or title. No judging needed: an event is right when the name (in
 * any script) is in its title, venue or description.
 */
async function names() {
  const cases = JSON.parse(readFileSync('scripts/semantic-eval/names.json', 'utf8')) as [string, string][];
  const out = await rank(cases.map(([q]) => q));
  const byId = new Map(events.map((e) => [e.id, e]));
  const totals: Record<string, { found: number; first: number }> = {};
  const rows: Record<string, unknown>[] = [];
  let counted = 0;
  for (const [q, pattern] of cases) {
    const re = new RegExp(pattern, 'iu');
    const matches = (e: TbilisiEvent) => re.test([e.title, e.titleKa, e.venue, e.description].join(' '));
    const there = events.filter((e) => Date.parse(e.end ?? e.start) + 3 * 3_600_000 > now.getTime() && matches(e)).length;
    if (!there) {
      console.log(`${q}: no such event in this build, skipped`);
      continue;
    }
    counted++;
    const row: Record<string, unknown> = { query: q, there };
    for (const [system, hits] of Object.entries(out[q]!)) {
      if (/float|int8$|384|hybrid/.test(system) && system !== 'int8-no-category') continue;
      const right = hits.map((h) => matches(byId.get(h.id)!));
      const found = right.filter(Boolean).length;
      const total = (totals[system] ??= { found: 0, first: 0 });
      total.found += found / Math.min(there, TOP);
      total.first += right[0] ? 1 : 0;
      row[system] = `${found}/${Math.min(there, TOP)}`;
    }
    rows.push(row);
  }
  console.table(rows);
  console.table(
    Object.entries(totals).map(([system, t]) => ({
      system,
      'share of the matching events in the top 8': +(t.found / counted).toFixed(2),
      'first result is right': `${t.first}/${counted}`,
    })),
  );
}

if (process.argv[2] === 'report') report();
else if (process.argv[2] === 'names') await names();
else await run();
