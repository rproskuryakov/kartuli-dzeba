/**
 * Runs the phrases in worker/eval-cases.ts through the real Gemini model and reports which
 * structured queries differ from what we expect. Needs GEMINI_API_KEY; without it, exits quietly.
 *
 *   GEMINI_API_KEY=... npm run eval:gemini
 *
 * Uses a few requests per run (one per phrase). Model and timeout: GEMINI_MODEL, GEMINI_TIMEOUT_MS.
 * GEMINI_EVAL_FILTER=regex runs only the phrases it matches, e.g. '[\u10D0-\u10FF]' for Georgian.
 */
import { normalize } from '../src/lib/search.ts';
import { EVAL_CASES } from '../worker/eval-cases.ts';
import { askGemini } from '../worker/gemini.ts';
import type { StructuredQuery } from '../worker/structured-query.ts';

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
  console.log('GEMINI_API_KEY is not set; nothing to evaluate.');
  process.exit(0);
}

function problems(got: StructuredQuery, expect: (typeof EVAL_CASES)[number]['expect']): string[] {
  const out: string[] = [];
  for (const key of ['when', 'weekday', 'month', 'day', 'timeOfDay', 'maxPrice'] as const) {
    if (key in expect && got[key] !== (expect[key] ?? (key === 'maxPrice' ? null : undefined))) {
      out.push(`${key}: expected ${JSON.stringify(expect[key] ?? null)}, got ${JSON.stringify(got[key])}`);
    }
  }
  for (const key of ['districts', 'categories'] as const) {
    for (const want of expect[key] ?? []) if (!got[key].includes(want)) out.push(`${key}: missing ${want}`);
  }
  const words = got.terms.flatMap((t) => [t.word, ...t.synonyms]).map(normalize);
  for (const want of expect.terms ?? []) if (!words.includes(normalize(want))) out.push(`terms: missing ${want}`);
  const synonyms = got.terms.flatMap((t) => t.synonyms).map(normalize);
  for (const want of expect.translations ?? []) if (!synonyms.includes(normalize(want))) out.push(`synonyms: missing ${want}`);
  if (expect.related?.length) {
    const related = got.terms.flatMap((t) => t.related).map(normalize);
    if (!expect.related.some((w) => related.includes(normalize(w)))) {
      out.push(`related: none of ${expect.related.join(', ')}; got ${related.join(', ') || 'nothing'}`);
    }
  }
  return out;
}

const filter = process.env.GEMINI_EVAL_FILTER;
const cases = filter ? EVAL_CASES.filter((c) => new RegExp(filter, 'iu').test(c.phrase)) : EVAL_CASES;
let failed = 0;
// The free tier allows only a few requests a minute.
const pauseMs = Number(process.env.GEMINI_EVAL_PAUSE_MS ?? 4000);
for (const { phrase, expect } of cases) {
  await new Promise((r) => setTimeout(r, pauseMs));
  const t0 = Date.now();
  try {
    const got = await askGemini(phrase, {
      apiKey,
      model: process.env.GEMINI_MODEL,
      timeoutMs: Number(process.env.GEMINI_TIMEOUT_MS) || 10_000,
    });
    const bad = problems(got, expect);
    if (bad.length) failed++;
    console.log(`${bad.length ? 'FAIL' : 'ok  '} ${phrase} (${Date.now() - t0} ms)`);
    for (const b of bad) console.log(`       ${b}`);
  } catch (err) {
    failed++;
    console.log(`FAIL ${phrase}\n       ${err instanceof Error ? err.message : err}`);
  }
}
console.log(`\n${cases.length - failed}/${cases.length} passed`);
process.exit(failed ? 1 : 0);
