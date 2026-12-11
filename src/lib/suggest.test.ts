import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EVENTS, MOCK_NOW } from '../data/events.ts';
import { parseQuery, searchEvents } from './search.ts';
import { SUGGESTED_PHRASES, acceptPhrase, acceptPlace, suggestEvents, suggestPhrases, suggestPlaces } from './suggest.ts';

const now = new Date(MOCK_NOW);
const texts = (raw: string, caret = raw.length) => suggestPhrases(raw, caret, now).map((s) => s.text);

test('every suggested phrase is understood by the parser as a single piece', () => {
  for (const phrase of SUGGESTED_PHRASES) {
    const chips = parseQuery(phrase, now).chips;
    assert.equal(chips.length, 1, `"${phrase}" gives ${chips.length} chips`);
  }
});

test('completes the phrase at the caret and keeps earlier words', () => {
  const suggestions = suggestPhrases('jazz this we', 12, now);
  assert.deepEqual(suggestions.map((s) => s.text), ['this week', 'this weekend', 'wednesday']);
  const weekend = suggestions[1]!;
  assert.equal(weekend.hint, 'when: Weekend · Sat 12 – Sun 13 Dec');
  assert.deepEqual(acceptPhrase('jazz this we', weekend), { value: 'jazz this weekend ', caret: 18 });
});

test('multi-word context wins over single-word matches', () => {
  assert.deepEqual(texts('in s'), ['in Samgori', 'in Sololaki', 'in Saburtalo']);
  assert.equal(texts('late n')[0], 'late night');
});

test('Georgian and Russian prefixes are completed', () => {
  assert.deepEqual(texts('ღვ'), ['ღვინო']);
  assert.ok(texts('бал').includes('балет'));
});

test('no suggestions mid-word, after a space, or for one letter', () => {
  assert.deepEqual(texts('tonig', 3), []);
  assert.deepEqual(texts('tonight '), []);
  assert.deepEqual(texts('t'), []);
});

test('event suggestions come from the current results', () => {
  const raw = 'swa';
  const { results } = searchEvents(EVENTS, parseQuery(raw, now), now);
  assert.deepEqual(
    suggestEvents(raw, raw.length, results).map((e) => e.id),
    ['swan-lake'],
  );
});

test('venue suggestions start from the typed word and replace it', () => {
  const venue = EVENTS.find((e) => e.venue.includes(' '))!.venue;
  const typed = venue.split(/\s+/).at(-1)!.slice(0, 3).toLowerCase();
  const raw = `jazz ${typed}`;
  const places = suggestPlaces(raw, raw.length, EVENTS);
  assert.ok(places.some((p) => p.venue === venue));
  const pick = places.find((p) => p.venue === venue)!;
  assert.equal(acceptPlace(raw, pick).value, `jazz ${venue} `);
});

test('no venue suggestions for one letter or a finished name', () => {
  assert.deepEqual(suggestPlaces('a', 1, EVENTS), []);
  const venue = EVENTS[0]!.venue;
  assert.ok(!suggestPlaces(venue, venue.length, EVENTS).some((p) => p.venue === venue));
});
