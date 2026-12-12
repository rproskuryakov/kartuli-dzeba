import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TbilisiEvent } from '../data/events.ts';
import { fillCategories } from './categorize.ts';
import { decodeIndex, EMBEDDING_DIMS, encodeIndex } from './embed.ts';

const vector = (x: number, y: number) => {
  const v = new Int8Array(EMBEDDING_DIMS);
  v[0] = x;
  v[1] = y;
  return v;
};
const event = (id: string, categories: TbilisiEvent['categories']) => ({ id, categories }) as TbilisiEvent;
const index = (entries: [string, number, number][]) =>
  decodeIndex(encodeIndex(entries.map(([id, x, y]) => ({ id, vector: vector(x, y) }))).buffer)!;

test('copies the categories of the nearest categorised event', () => {
  const events = [event('new', []), event('jazz', ['music', 'nightlife']), event('play', ['theatre'])];
  const out = fillCategories(index([['new', 127, 20], ['jazz', 127, 0], ['play', 0, 127]]), events);
  assert.deepEqual(out[0]!.categories, ['music', 'nightlife']);
  assert.equal(out[1], events[1]);
});

test('a guess is never copied on to another event', () => {
  // "b" is closest to "a", which has no category of its own.
  const events = [event('a', []), event('b', []), event('play', ['theatre'])];
  const out = fillCategories(index([['a', 127, 0], ['b', 127, 1], ['play', 0, 127]]), events);
  assert.deepEqual(out.map((e) => e.categories), [['theatre'], ['theatre'], ['theatre']]);
});

test('leaves events without a vector, or with nothing to copy from', () => {
  const lone = [event('new', [])];
  assert.deepEqual(fillCategories(index([['new', 127, 0]]), lone), lone);
  const unindexed = [event('new', []), event('play', ['theatre'])];
  assert.deepEqual(fillCategories(index([['play', 127, 0]]), unindexed), unindexed);
});
