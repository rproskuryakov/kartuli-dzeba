import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EVENTS, MOCK_NOW } from '../data/events.ts';
import { parseQuery, searchEvents } from './search.ts';
import { latinize } from './translit.ts';

const now = new Date(MOCK_NOW);
const ids = (q: string) => searchEvents(EVENTS, parseQuery(q, now), now).results.map((r) => r.event.id);

test('Georgian and Russian words get Latin spellings', () => {
  assert.equal(latinize('მტკვარი'), 'mtkvari');
  assert.equal(latinize('ჰამლეტი'), 'hamleti');
  assert.equal(latinize('балет'), 'balet');
  assert.equal(latinize('щи'), 'shchi');
  assert.equal(latinize('jazz 5'), 'jazz 5');
});

test('a Latin query finds a Georgian title and the other way round', () => {
  assert.ok(ids('gedebis').includes('swan-lake')); // გედების ტბა
  assert.ok(ids('hamleti').includes('hamlet-rustaveli')); // ჰამლეტი is only in the Georgian title
  assert.deepEqual(ids('ჰამლეტი'), ['hamlet-rustaveli']);
  assert.ok(ids('гамлет').includes('hamlet-rustaveli'));
});

test('a match in the same script ranks above one through transliteration', () => {
  const [first] = searchEvents(EVENTS, parseQuery('hamlet', now), now).results;
  const viaLatin = searchEvents(EVENTS, parseQuery('hamleti', now), now).results[0]!;
  assert.equal(first!.event.id, viaLatin.event.id);
  assert.ok(first!.score > viaLatin.score);
});
