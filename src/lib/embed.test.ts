import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  decodeIndex,
  docText,
  embedBatch,
  EMBEDDING_DIMS,
  encodeIndex,
  quantize,
  similarities,
} from './embed.ts';

/** A vector pointing mostly along one axis. */
const axis = (i: number, value = 0.5) => Array.from({ length: EMBEDDING_DIMS }, (_, j) => (j === i ? value : 0.001));

const answer = (vectors: number[][]) => new Response(JSON.stringify({ embeddings: vectors.map((values) => ({ values })) }));

test('the document text holds what an event is about', () => {
  const text = docText({ title: 'Jazz Night', titleKa: 'ჯაზის საღამო', categories: ['music'], venue: 'Fabrika', description: 'A trio.', tags: [] });
  assert.equal(text, 'title: Jazz Night / ჯაზის საღამო | text: music. Fabrika. A trio.');
});

test('quantize scales the largest value to 127 and keeps signs', () => {
  assert.deepEqual([...quantize([0.1, -0.2, 0])], [64, -127, 0]);
  assert.deepEqual([...quantize([0, 0])], [0, 0]);
});

test('an index survives encoding, and ranks by similarity', () => {
  const file = encodeIndex([
    { id: 'first', vector: quantize(axis(0)) },
    { id: 'second', vector: quantize(axis(1)) },
  ]);
  const index = decodeIndex(file.buffer)!;
  assert.deepEqual(index.ids, ['first', 'second']);
  const [a, b] = similarities(index, axis(1, 3));
  assert.ok(b!.score > 0.99 && b!.score <= 1.000001, `${b!.score}`);
  assert.ok(a!.score < 0.2, `${a!.score}`);
});

test('an empty index decodes; other files are refused', () => {
  assert.deepEqual(decodeIndex(encodeIndex([]).buffer)!.ids, []);
  assert.equal(decodeIndex(new ArrayBuffer(0)), null);
  assert.equal(decodeIndex(new TextEncoder().encode('<!doctype html>').buffer), null);
  const file = encodeIndex([{ id: 'x', vector: quantize(axis(0)) }]);
  assert.equal(decodeIndex(file.slice(0, -1).buffer), null);
});

test('embedBatch retries a rate limit and a dropped connection', async () => {
  const waits: number[] = [];
  const replies = [() => new Response('slow down', { status: 429 }), () => { throw new TypeError('fetch failed'); }, () => answer([axis(0)])];
  const vectors = await embedBatch(['a'], {
    apiKey: 'key',
    fetch: (async () => replies.shift()!()) as typeof fetch,
    sleep: async (ms) => void waits.push(ms),
    retryDelaysMs: [1, 2, 3],
  });
  assert.equal(vectors.length, 1);
  assert.deepEqual(waits, [1, 2]);
});

test('embedBatch gives up at once on a refused request, without leaking the key', async () => {
  let calls = 0;
  await assert.rejects(
    embedBatch(['a'], { apiKey: 'secret-key', fetch: (async () => (calls++, new Response('bad key', { status: 400 }))) as typeof fetch }),
    (err: Error) => err.message === 'embedding failed: HTTP 400',
  );
  assert.equal(calls, 1);
});

test('embedBatch refuses an answer with the wrong number of vectors', async () => {
  await assert.rejects(embedBatch(['a', 'b'], { apiKey: 'k', fetch: (async () => answer([axis(0)])) as typeof fetch }), /one vector per text/);
});
