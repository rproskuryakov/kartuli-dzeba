import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { BATCH_SIZE, decodeIndex, EMBEDDING_DIMS } from '../lib/embed.ts';
import { buildIndex } from './embeddings.ts';
import { EVENTS } from './events.ts';

const dirs: string[] = [];
const cacheDir = async () => {
  const dir = await mkdtemp(join(tmpdir(), 'embeddings-'));
  dirs.push(dir);
  return dir;
};
after(() => Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true }))));

/** Answers every text with the same vector and counts the texts asked for; fails after `limit` requests. */
function fakeGemini(limit = Infinity) {
  const asked: number[] = [];
  const fetch = (async (_url: unknown, init: RequestInit) => {
    if (asked.length >= limit) return new Response('no', { status: 400 });
    const { requests } = JSON.parse(init.body as string) as { requests: unknown[] };
    asked.push(requests.length);
    const values = Array.from({ length: EMBEDDING_DIMS }, (_, i) => (i === 0 ? -1 : 0.5));
    return new Response(JSON.stringify({ embeddings: requests.map(() => ({ values })) }));
  }) as typeof globalThis.fetch;
  return { fetch, asked, total: () => asked.reduce((a, b) => a + b, 0) };
}

const silent = () => {};
const events = Array.from({ length: BATCH_SIZE + 2 }, (_, i) => ({ ...EVENTS[0]!, id: `e${i}`, title: `Event ${i}` }));

test('every event gets a vector, and a second build asks for nothing', async () => {
  const dir = await cacheDir();
  const first = fakeGemini();
  const file = await buildIndex(events, { apiKey: 'k', cacheDir: dir, fetch: first.fetch, log: silent });
  assert.deepEqual(first.asked, [BATCH_SIZE, 2]);
  const index = decodeIndex(file.buffer)!;
  assert.equal(index.ids.length, events.length);
  assert.deepEqual([index.data[0], index.data[1]], [-127, 64]); // signs survive the cache

  const second = fakeGemini();
  const again = await buildIndex(events, { apiKey: 'k', cacheDir: dir, fetch: second.fetch, log: silent });
  assert.equal(second.total(), 0);
  assert.deepEqual(again, file);
});

test('showings with the same text are embedded once', async () => {
  const gemini = fakeGemini();
  const twins = [{ ...EVENTS[0]!, id: 'a' }, { ...EVENTS[0]!, id: 'b' }];
  const file = await buildIndex(twins, { apiKey: 'k', cacheDir: await cacheDir(), fetch: gemini.fetch, log: silent });
  assert.equal(gemini.total(), 1);
  assert.deepEqual(decodeIndex(file.buffer)!.ids, ['a', 'b']);
});

test('a failure part way keeps what was embedded', async () => {
  const messages: string[] = [];
  const file = await buildIndex(events, { apiKey: 'k', cacheDir: await cacheDir(), fetch: fakeGemini(1).fetch, log: (m) => messages.push(m) });
  assert.equal(decodeIndex(file.buffer)!.ids.length, BATCH_SIZE);
  assert.match(messages.join('\n'), /WARNING: embedding failed: HTTP 400/);
});

test('without a key the index is empty', async () => {
  const file = await buildIndex(events, { log: silent });
  assert.deepEqual(decodeIndex(file.buffer)!.ids, []);
});
