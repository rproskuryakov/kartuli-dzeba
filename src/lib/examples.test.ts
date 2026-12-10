import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EVENTS, MOCK_NOW } from '../data/events.ts';
import { FIXTURE_EXAMPLES, pickExamples } from './examples.ts';
import { parseQuery, searchEvents } from './search.ts';

const now = new Date(MOCK_NOW);

test('every fixture example finds something', () => {
  for (const q of FIXTURE_EXAMPLES) {
    assert.ok(searchEvents(EVENTS, parseQuery(q, now), now).results.length > 0, q);
  }
});

test('live examples are only those that find enough events', () => {
  const picked = pickExamples(['tonight', 'zzzz nothing like this', 'this weekend'], EVENTS, now);
  assert.ok(!picked.includes('zzzz nothing like this'));
  assert.ok(picked.length <= 2);
  assert.equal(pickExamples(['tonight', 'this weekend'], EVENTS, now, 1).length <= 1, true);
});
