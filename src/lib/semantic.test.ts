import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EVENTS, MOCK_NOW, type TbilisiEvent } from '../data/events.ts';
import { dropChip, chipsOf, fromParsed, run, runRelaxed, toggle } from './filters.ts';
import { parseQuery, type ParsedQuery } from './search.ts';
import { parseSimilar, SIMILARITY_WINDOW, withSimilar } from './semantic.ts';

const now = new Date(MOCK_NOW);
const base = EVENTS[0]!;
const make = (id: string, title: string, over: Partial<TbilisiEvent> = {}): TbilisiEvent => ({
  ...base, id, title, titleKa: undefined, description: '', tags: [], venue: 'Hall', categories: [], moreStarts: undefined, ...over,
});
const events = [
  make('waltz', 'Candlelight waltzes'),
  make('play', 'A love story', { categories: ['theatre'] }),
  make('romantics', 'The Romantic Trio'),
  make('expo', 'Trade expo'),
];
const similar: [string, number][] = [['waltz', 0.7], ['play', 0.68], ['romantics', 0.66], ['expo', 0.5], ['gone', 0.99]];
const has = (id: string) => events.some((e) => e.id === id);

/** A reading with a guessed category, as Gemini gives for a mood. */
const guessed = (raw: string): ParsedQuery => ({
  ...parseQuery(raw, now),
  categories: ['food'],
  chips: [{ kind: 'category', label: 'Food', spans: [] }],
});

const semantic = (raw: string) => withSimilar(guessed(raw), parseQuery(raw, now), similar, has);
const ids = (results: { event: TbilisiEvent }[]) => results.map((r) => r.event.id);

test('a guessed category stops filtering, and the cutoff is set from the closest event shown', () => {
  const q = semantic('romantic');
  assert.deepEqual(q.categories, []);
  assert.deepEqual(q.chips, []);
  assert.equal(q.similar!.floor, 0.7 - SIMILARITY_WINDOW);
});

test('a phrase that is all filters is left as it is', () => {
  const q = parseQuery('theatre this weekend', now);
  assert.equal(withSimilar(q, q, similar, has), q);
  assert.equal(withSimilar(guessed('romantic'), parseQuery('romantic', now), [], has).similar, undefined);
});

test('word matches and close meanings are merged; far ones are left out', () => {
  const out = run(events, fromParsed(semantic('romantic'), now), now);
  // "romantics" has the word and is close; the others only mean it; "expo" is too far.
  assert.deepEqual(ids(out.results), ['romantics', 'waltz', 'play']);
  assert.equal(out.relaxed, false);
});

test('an exact name stays first even when its meaning is far off', () => {
  const out = run(events, fromParsed(semantic('expo'), now), now);
  assert.ok(ids(out.results).includes('expo'));
});

test('a clicked category still filters, and removing the words ends the semantic search', () => {
  const f = fromParsed(semantic('romantic'), now);
  assert.deepEqual(ids(run(events, toggle(f, 'cat', 'theatre'), now).results), ['play']);
  const chip = chipsOf(f, { cat: (c) => c }).find((c) => c.group === 'text')!;
  const without = dropChip(f, chip);
  assert.equal(without.similar, undefined);
  assert.equal(run(events, without, now).results.length, events.length);
});

test('a mood Gemini read only as a category still shows its words as a chip', () => {
  const parsed = { ...guessed('laugh out loud'), terms: [] };
  const f = fromParsed(withSimilar(parsed, parseQuery('laugh out loud', now), similar, has), now);
  assert.equal(f.text, 'laugh out loud');
});

test('when filters leave nothing close, they are dropped and named', () => {
  const f = toggle(fromParsed(semantic('romantic'), now), 'district', 'Samgori');
  const out = runRelaxed(events.map((e) => ({ ...e, district: 'Vake' as const })), f, now);
  assert.deepEqual(out.dropped, ['district']);
  assert.ok(out.results.length > 0);
});

test('parseSimilar keeps only well-formed pairs', () => {
  assert.deepEqual(parseSimilar([['a', 0.5], ['b'], 'c', [1, 2]]), [['a', 0.5]]);
  assert.deepEqual(parseSimilar(undefined), []);
});
