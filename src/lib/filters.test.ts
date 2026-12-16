import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EVENTS, MOCK_NOW } from '../data/events.ts';
import { activeCount, chipsOf, dropChip, emptyFilters, facetCount, fromParsed, resolveAuto, run, runRelaxed, sectionsOf, toggle, withDate } from './filters.ts';
import { dayHeading } from './days.ts';
import { parseQuery, resolveWhen } from './search.ts';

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

test('late, with little left today, auto opens on tomorrow', () => {
  // Tbilisi time on 10 January 2027 (hours past 23 run into the 11th).
  const at = (h: number, d = 10) => new Date(Date.UTC(2027, 0, d, h - 4));
  const timed = (id: string, h: number, d = 10) => ({ ...EVENTS[0]!, id, allDay: false, start: at(h, d).toISOString(), end: undefined, moreStarts: undefined });
  const run_ = { ...EVENTS[0]!, id: 'run', allDay: true, start: at(5, 2).toISOString(), end: at(23, 20).toISOString(), moreStarts: undefined };
  const events = [run_, timed('a', 19), timed('b', 23), timed('c', 19, 11)];
  const when = (now: Date, list = events) => resolveAuto(list, emptyFilters(), now).when;
  assert.equal(when(at(15)), 'today');
  assert.equal(when(at(22)), 'tomorrow');
  assert.equal(when(at(25)), 'tomorrow');
  // Enough still to come, or nothing tomorrow: stay.
  assert.equal(when(at(22), [...events, ...['d', 'e', 'f', 'g'].map((id) => timed(id, 23))]), 'today');
  assert.equal(when(at(22), [timed('b', 23)]), 'today');
});

test('sections name the day only when the list has several', () => {
  const all = run(EVENTS, { ...emptyFilters(), when: 'any' }, now).results.map((r) => r.event);
  const sections = sectionsOf(all, now);
  assert.equal(sections.reduce((n, s) => n + s.ids.length, 0), all.length);
  assert.ok(sections[0]!.label.includes('·'));
  assert.equal(sectionsOf(all.slice(0, 1), now)[0]!.label.includes('Today'), false);
});

test('on a chosen day, a run that began earlier follows that day\'s timed events', () => {
  const day = (d: number, h: number) => new Date(Date.UTC(2027, 0, d, h - 4)).toISOString();
  const run_ = { ...EVENTS[0]!, id: 'run', allDay: true, start: day(2, 5), end: day(30, 23) };
  const timed = { ...EVENTS[0]!, id: 'timed', allDay: false, start: day(10, 19), end: undefined };
  const sections = sectionsOf([run_, timed], new Date(day(1, 12)), new Date(day(10, 5)));
  assert.deepEqual(sections.map((s) => s.ids), [['timed'], ['run']]);
  assert.equal(sections[1]!.label.includes('·'), false);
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

test('after midnight, today and a picked day are still the evening that has not ended', () => {
  const evening = new Date('2026-12-14T23:00:00+04:00');
  const night = new Date('2026-12-15T03:18:00+04:00');
  assert.deepEqual(withDate(emptyFilters(), '2026-12-14', night).range, withDate(emptyFilters(), '2026-12-14', evening).range);
  assert.deepEqual(resolveWhen({ kind: 'today' }, night), resolveWhen({ kind: 'today' }, evening));
  assert.equal(dayHeading(new Date('2026-12-15T19:00:00+04:00'), night), 'Tomorrow');
});

test('a picked day leaves out the shows of the night before', () => {
  const at = new Date('2026-12-15T12:00:00+04:00');
  const show = (id: string, start: string, end?: string) => ({ ...EVENTS[0]!, id, start, end, moreStarts: undefined });
  const events = [
    show('last-night', '2026-12-15T22:00:00+04:00'),
    show('until-four', '2026-12-15T22:00:00+04:00', '2026-12-16T04:00:00+04:00'),
    show('after-midnight', '2026-12-17T01:00:00+04:00'),
    show('evening', '2026-12-16T19:00:00+04:00'),
    show('run', '2026-12-01T05:00:00+04:00', '2026-12-30T23:59:00+04:00'),
  ];
  const ids = run(events, withDate(emptyFilters(), '2026-12-16', at), at).results.map((r) => r.event.id).sort();
  assert.deepEqual(ids, ['after-midnight', 'evening', 'run']);
});
