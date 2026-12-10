import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EVENTS, MOCK_NOW } from '../data/events.ts';
import { activeCount, chipsOf, dropChip, emptyFilters, facetCount, fromParsed, resolveAuto, run, runRelaxed, sectionsOf, toggle } from './filters.ts';
import { parseQuery } from './search.ts';

const now = new Date(MOCK_NOW);
const labels = { cat: (c: string) => c };

test('a typed phrase fills the filters', () => {
  const f = fromParsed(parseQuery('jazz tomorrow in Vera free', now), now);
  assert.equal(f.when, 'tomorrow');
  assert.equal(f.price, 'free');
  assert.deepEqual(f.districts, ['Vera']);
  assert.equal(f.text, 'jazz');
});

test('"after 9pm" stays a custom time with its own chip', () => {
  const f = fromParsed(parseQuery('after 9pm', now), now);
  assert.equal(f.time, 'custom');
  assert.ok(chipsOf(f, labels).some((c) => c.group === 'time'));
});

test('options toggle and chips drop', () => {
  let f = toggle(emptyFilters(), 'cat', 'music');
  f = toggle(f, 'cat', 'film');
  assert.deepEqual(f.categories, ['music', 'film']);
  f = toggle(f, 'time', 'evening');
  assert.equal(activeCount(f), 3);
  f = toggle(f, 'time', 'evening');
  assert.equal(f.time, null);
  f = dropChip(f, { group: 'cat', value: 'music', label: '' });
  assert.deepEqual(f.categories, ['film']);
});

test('facet counts agree with the list they lead to', () => {
  const f = emptyFilters();
  const n = facetCount(EVENTS, f, 'cat', 'music', now);
  assert.equal(n, run(EVENTS, toggle(f, 'cat', 'music'), now).results.length);
});

test('auto becomes today only when something is on today', () => {
  const r = resolveAuto(EVENTS, emptyFilters(), now);
  assert.ok(r.when === 'today' || r.when === 'any');
  const none = resolveAuto([], emptyFilters(), now);
  assert.equal(none.when, 'any');
});

test('sections name the day only when the list has several', () => {
  const all = run(EVENTS, { ...emptyFilters(), when: 'any' }, now).results.map((r) => r.event);
  const sections = sectionsOf(all, now);
  assert.equal(sections.reduce((n, s) => n + s.ids.length, 0), all.length);
  assert.ok(sections[0]!.label.includes('·'));
  assert.equal(sectionsOf(all.slice(0, 1), now)[0]!.label.includes('Today'), false);
});

test('filters survive a trip through URL parameters', async () => {
  const { toParams, applyParams } = await import('./filters.ts');
  let f = toggle(emptyFilters(), 'cat', 'music');
  f = toggle(f, 'when', 'weekend');
  f = toggle(f, 'price', 'free');
  const back = applyParams(emptyFilters(), new URLSearchParams(toParams(f)));
  assert.equal(back.when, 'weekend');
  assert.equal(back.price, 'free');
  assert.deepEqual(back.categories, ['music']);
  const custom = fromParsed(parseQuery('after 9pm under 50 lari', now), now);
  const again = applyParams(emptyFilters(), new URLSearchParams(toParams(custom)));
  assert.deepEqual(again.hours, custom.hours);
  assert.equal(again.maxPrice, custom.maxPrice);
});

test('relaxing leaves the filters alone and says which ones it gave up', () => {
  const f = fromParsed(parseQuery('jazz in Vera tomorrow', now), now);
  assert.equal(run(EVENTS, f, now).results.length, 0);
  const out = runRelaxed(EVENTS, f, now);
  assert.ok(out.results.length > 0);
  assert.deepEqual(out.dropped, ['district', 'when']);
  assert.deepEqual(f.districts, ['Vera']);
});
