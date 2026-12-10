import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EVENTS, MOCK_NOW } from '../src/data/events.ts';
import { createSearchHandler, PhraseCache, type SearchDeps, type SearchResponse } from './handler.ts';

const wrap = (o: unknown) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(o) }] } }] });
const jazzTonight = {
  when: 'none', weekday: null, month: null, day: null, timeOfDay: 'none', maxPrice: 30,
  districts: ['Sololaki'], categories: [], terms: [{ word: 'jazz', synonyms: ['ჯაზი', 'джаз'] }],
};

function setup(over: Partial<SearchDeps> & { geminiReply?: () => Response } = {}) {
  let calls = 0;
  const handler = createSearchHandler({
    load: async () => ({ events: EVENTS, now: new Date(MOCK_NOW) }),
    gemini: {
      apiKey: 'k',
      fetch: async () => {
        calls++;
        return over.geminiReply ? over.geminiReply() : new Response(JSON.stringify(wrap(jazzTonight)));
      },
    },
    ...over,
  });
  return { handler, calls: () => calls };
}

const post = (q: unknown) =>
  new Request('http://w/api/search', { method: 'POST', body: JSON.stringify({ q }) });
const read = async (res: Response) => (await res.json()) as SearchResponse;

test('Gemini output drives the search', async () => {
  const { handler } = setup();
  const out = await read(await handler(post('some jazz in old Sololaki, cheap')));
  assert.equal(out.source, 'gemini');
  assert.ok(out.structured, 'the site rebuilds its filters from this');
  assert.deepEqual(out.results.map((r) => r.id), ['trio-mtkvari']);
  assert.deepEqual(out.chips.map((c) => c.kind), ['price', 'district', 'term']);
});

test('a repeated phrase calls Gemini once, whatever its case and spacing', async () => {
  const { handler, calls } = setup();
  await handler(post('Jazz  in Sololaki'));
  await handler(post(' jazz in sololaki '));
  assert.equal(calls(), 1);
});

test('when Gemini fails the rules answer instead', async () => {
  const logs: string[] = [];
  const { handler } = setup({ geminiReply: () => new Response('nope', { status: 503 }), log: (m) => logs.push(m) });
  const out = await read(await handler(post('jazz in Sololaki under 30 lari')));
  assert.equal(out.source, 'rules');
  assert.deepEqual(out.results.map((r) => r.id), ['trio-mtkvari']);
  assert.deepEqual(logs, ['gemini failed, using rules: HTTP 503']);
});

test('without a key it never calls Gemini', async () => {
  const { handler, calls } = setup({ gemini: undefined });
  const out = await read(await handler(post('balet saturday')));
  assert.equal(out.source, 'rules');
  assert.equal(calls(), 0);
});

test('an empty phrase lists everything and skips Gemini', async () => {
  const { handler, calls } = setup();
  const out = await read(await handler(post('  ')));
  assert.equal(out.source, 'rules');
  assert.equal(out.results.length, EVENTS.length);
  assert.equal(calls(), 0);
});

test('GET with ?q= works too', async () => {
  const { handler } = setup({ gemini: undefined });
  const res = await handler(new Request('http://w/api/search?q=hamlett'));
  assert.deepEqual((await read(res)).results.map((r) => r.id), ['hamlet-rustaveli']);
});

test('bad requests get clear errors', async () => {
  const { handler } = setup();
  assert.equal((await handler(new Request('http://w/other'))).status, 404);
  assert.equal((await handler(new Request('http://w/api/search', { method: 'DELETE' }))).status, 405);
  assert.equal((await handler(new Request('http://w/api/search', { method: 'POST', body: 'not json' }))).status, 400);
  assert.equal((await handler(post(42))).status, 400);
  assert.equal((await handler(post(null))).status, 400);
  assert.equal((await handler(new Request('http://w/api/search', { method: 'POST', body: 'x'.repeat(5000) }))).status, 413);
});

test('CORS headers appear only when an origin is configured', async () => {
  const closed = setup({ gemini: undefined }).handler;
  assert.equal((await closed(post('x'))).headers.get('access-control-allow-origin'), null);
  const open = setup({ gemini: undefined, allowedOrigin: 'https://site.example' }).handler;
  assert.equal((await open(post('x'))).headers.get('access-control-allow-origin'), 'https://site.example');
  const pre = await open(new Request('http://w/api/search', { method: 'OPTIONS' }));
  assert.equal(pre.status, 204);
});

test('PhraseCache expires and evicts the least recently used', () => {
  const c = new PhraseCache(2, 1000);
  const q = { when: 'none' } as never;
  c.set('a', q, 0);
  c.set('b', q, 0);
  assert.ok(c.get('a', 10)); // a is now the freshest
  c.set('c', q, 10);
  assert.equal(c.get('b', 10), undefined);
  assert.ok(c.get('a', 10));
  assert.equal(c.get('a', 2000), undefined);
});
