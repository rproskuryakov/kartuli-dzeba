import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EVENTS, MOCK_NOW } from '../src/data/events.ts';
import { parseQuery, searchEvents } from '../src/lib/search.ts';
import { parseStructuredQuery, removeFromStructured, toParsedQuery, type StructuredQuery } from './structured-query.ts';

const now = new Date(MOCK_NOW); // Tuesday 8 Dec 2026, 18:00 in Tbilisi

const empty: StructuredQuery = {
  when: 'none', weekday: null, month: null, day: null, timeOfDay: 'none', maxPrice: null,
  districts: [], categories: [], terms: [],
};

function ids(q: StructuredQuery): string[] {
  return searchEvents(EVENTS, toParsedQuery('x', q, now), now).results.map((r) => r.event.id);
}

test('a structured query matches what the rule parser makes of the same phrase', () => {
  const rules = parseQuery('jazz in Sololaki under 30 lari', now);
  const structured = toParsedQuery(
    rules.raw,
    { ...empty, maxPrice: 30, districts: ['Sololaki'], terms: [{ word: 'jazz', synonyms: ['ჯაზი', 'джаз'], related: [] }] },
    now,
  );
  const a = searchEvents(EVENTS, rules, now).results.map((r) => r.event.id);
  const b = searchEvents(EVENTS, structured, now).results.map((r) => r.event.id);
  assert.deepEqual(b, a);
});

test('date tokens resolve to the same ranges as the regex parser', () => {
  for (const [token, phrase] of [
    ['tonight', 'tonight'],
    ['tomorrow', 'tomorrow'],
    ['this_weekend', 'this weekend'],
    ['next_week', 'next week'],
  ] as const) {
    const a = parseQuery(phrase, now);
    const b = toParsedQuery(phrase, { ...empty, when: token }, now);
    assert.deepEqual(b.range, a.range, token);
    assert.deepEqual(b.hours, a.hours, token);
    assert.equal(b.chips[0]!.label, a.chips[0]!.label, token);
  }
  const weekday = toParsedQuery('', { ...empty, when: 'weekday', weekday: 5 }, now);
  assert.deepEqual(weekday.range, parseQuery('friday', now).range);
  const date = toParsedQuery('', { ...empty, when: 'date', month: 12, day: 12 }, now);
  assert.deepEqual(date.range, parseQuery('12 december', now).range);
});

test('a month token resolves like "in <month>" in the rule parser', () => {
  const a = parseQuery('in january', now);
  const b = toParsedQuery('', { ...empty, when: 'month', month: 1 }, now);
  assert.deepEqual(b.range, a.range);
  assert.equal(b.chips[0]!.label, a.chips[0]!.label);
  assert.equal(toParsedQuery('', { ...empty, when: 'month', month: null }, now).range, undefined);
});

test('a date already past this year rolls to the next', () => {
  const q = toParsedQuery('', { ...empty, when: 'date', month: 1, day: 5 }, now);
  assert.equal(q.chips[0]!.label, 'Tue 5 Jan');
  assert.ok(q.range!.from.getUTCFullYear() === 2027);
});

test('impossible or incomplete dates are ignored', () => {
  for (const q of [
    { ...empty, when: 'date', month: 2, day: 31 },
    { ...empty, when: 'date', month: 2, day: null },
    { ...empty, when: 'weekday', weekday: null },
  ] as const) {
    assert.equal(toParsedQuery('', q, now).range, undefined);
  }
});

test('free and time of day become filters and chips', () => {
  const q = toParsedQuery('', { ...empty, maxPrice: 0, timeOfDay: 'late_night' }, now);
  assert.equal(q.maxPrice, 0);
  assert.deepEqual(q.hours, [21, 29]);
  assert.deepEqual(q.chips.map((c) => c.label), ['Late night', 'Free']);
  assert.ok(ids({ ...empty, maxPrice: 0 }).every((id) => EVENTS.find((e) => e.id === id)!.priceGel === 0));
});

test('validation drops values outside our vocabularies and clamps the rest', () => {
  const parsed = parseStructuredQuery({
    when: 'this_weekend',
    weekday: 9,
    month: 13,
    day: 0,
    timeOfDay: 'teatime',
    maxPrice: -5,
    districts: ['Vake', 'Atlantis', 7],
    categories: ['music', 'weapons'],
    terms: [
      { word: ' jazz ', synonyms: ['ჯაზი', 4, ''] },
      { word: '', synonyms: [] },
      { synonyms: ['x'] },
      { word: 'a'.repeat(100), synonyms: [] },
    ],
  })!;
  assert.equal(parsed.weekday, null);
  assert.equal(parsed.month, null);
  assert.equal(parsed.day, null);
  assert.equal(parsed.timeOfDay, 'none');
  assert.equal(parsed.maxPrice, null);
  assert.deepEqual(parsed.districts, ['Vake']);
  assert.deepEqual(parsed.categories, ['music']);
  assert.deepEqual(parsed.terms.map((t) => t.word.length), [4, 40]);
  assert.deepEqual(parsed.terms[0]!.synonyms, ['ჯაზი']);
});

test('output without a usable "when" is rejected', () => {
  assert.equal(parseStructuredQuery(null), null);
  assert.equal(parseStructuredQuery([]), null);
  assert.equal(parseStructuredQuery({ when: 'next year' }), null);
});

test('term count is capped', () => {
  const terms = Array.from({ length: 20 }, (_, i) => ({ word: `w${i}`, synonyms: [] }));
  assert.equal(parseStructuredQuery({ ...empty, terms })!.terms.length, 6);
});

test('removing a chip drops exactly the filter it stands for', () => {
  const q: StructuredQuery = {
    when: 'tonight', weekday: null, month: null, day: null, timeOfDay: 'evening', maxPrice: 40,
    districts: ['Vera', 'Vake'], categories: ['music', 'theatre'],
    terms: [{ word: 'jazz', synonyms: ['blues'], related: [] }, { word: 'wine', synonyms: [], related: [] }],
  };
  const chips = toParsedQuery('x', q, now).chips;
  const find = (kind: string, label?: string) => chips.find((c) => c.kind === kind && (!label || c.label === label))!;

  assert.equal(removeFromStructured(q, find('when')).when, 'none');
  assert.equal(removeFromStructured(q, find('time')).timeOfDay, 'none');
  assert.equal(removeFromStructured(q, find('price')).maxPrice, null);
  assert.deepEqual(removeFromStructured(q, find('district', 'Vera')).districts, ['Vake']);
  assert.deepEqual(removeFromStructured(q, find('category', 'Music')).categories, ['theatre']);
  assert.deepEqual(removeFromStructured(q, find('term', '“jazz”')).terms.map((t) => t.word), ['wine']);
  const without = toParsedQuery('x', removeFromStructured(q, find('price')), now).chips;
  assert.equal(without.length, chips.length - 1);
});

test('related words are single, deduplicated and capped', () => {
  const parsed = parseStructuredQuery({
    ...empty,
    terms: [{ word: 'jazz', synonyms: ['ჯაზი'], related: ['blues', 'live music', 'Jazz', 'ჯაზი', 4, ...'abcdefgh'] }],
  })!;
  assert.deepEqual(parsed.terms[0]!.related, ['blues', 'a', 'b', 'c', 'd', 'e']);
  // A model that leaves "related" out still gives a usable query.
  assert.deepEqual(parseStructuredQuery({ ...empty, terms: [{ word: 'jazz', synonyms: [] }] })!.terms[0]!.related, []);
});

test('related words match, but rank below the word itself', () => {
  const q: StructuredQuery = { ...empty, terms: [{ word: 'ballet', synonyms: [], related: ['hamlet'] }] };
  const out = searchEvents(EVENTS, toParsedQuery('x', q, now), now).results;
  assert.equal(out[0]!.event.id, 'swan-lake');
  const hamlet = out.find((r) => r.event.id === 'hamlet-rustaveli')!;
  assert.ok(hamlet, 'the related word finds the play');
  assert.ok(hamlet.score < out[0]!.score);
});

test('an implausibly high price limit is dropped, not kept as a filter', () => {
  const base = { when: 'none', weekday: null, month: null, day: null, timeOfDay: 'none', districts: [], categories: [], terms: [] };
  assert.equal(parseStructuredQuery({ ...base, maxPrice: 9999 })!.maxPrice, null);
  assert.equal(parseStructuredQuery({ ...base, maxPrice: 5001 })!.maxPrice, null);
  assert.equal(parseStructuredQuery({ ...base, maxPrice: 5000 })!.maxPrice, 5000);
  assert.equal(parseStructuredQuery({ ...base, maxPrice: 0 })!.maxPrice, 0);
});
