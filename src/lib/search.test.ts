import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EVENTS, MOCK_NOW } from '../data/events.ts';
import { parseQuery, removeChip, searchEvents } from './search.ts';

const now = new Date(MOCK_NOW); // Tuesday 8 Dec 2026, 18:00 in Tbilisi

function ids(query: string): string[] {
  return searchEvents(EVENTS, parseQuery(query, now), now).results.map((r) => r.event.id);
}

test('an empty query lists upcoming events by date, with ongoing ones first', () => {
  const all = ids('');
  assert.equal(all[0], 'contemporary-painting');
  assert.equal(all.length, EVENTS.length);
});

test('tonight keeps evening events on the mock day', () => {
  assert.deepEqual(ids('tonight').sort(), ['contemporary-painting', 'saperavi-after-dark', 'trio-mtkvari'].sort());
});

test('weekend resolves to Saturday and Sunday', () => {
  const q = parseQuery('free things this weekend', now);
  assert.equal(q.maxPrice, 0);
  assert.match(q.chips.find((c) => c.kind === 'when')!.label, /Sat 12 – Sun 13 Dec/);
  assert.deepEqual(
    ids('free things this weekend').sort(),
    ['art-nouveau-walk', 'dry-bridge-flea', 'fabrika-winter-market', 'lisi-winter-run', 'mtatsminda-sunset-hike'].sort(),
  );
});

test('friday night finds the club night that starts just before midnight', () => {
  assert.ok(ids('techno friday night').includes('bassiani-friday'));
  assert.ok(!ids('techno friday night').includes('basement-noise'));
});

test('price, district and category combine', () => {
  const q = parseQuery('jazz in Sololaki under 30 lari', now);
  assert.deepEqual(q.districts, ['Sololaki']);
  assert.equal(q.maxPrice, 30);
  assert.deepEqual(ids('jazz in Sololaki under 30 lari'), ['trio-mtkvari']);
});

test('Georgian and Russian keywords are understood', () => {
  assert.deepEqual(parseQuery('ღვინო', now).categories, ['drinks']);
  assert.deepEqual(ids('балет в субботу'), ['swan-lake']);
});

test('typos still match', () => {
  assert.deepEqual(ids('hamlett'), ['hamlet-rustaveli']);
  assert.ok(ids('khinkaly').includes('khinkali-masterclass'));
});

test('when not every word matches, results are relaxed rather than empty', () => {
  const out = searchEvents(EVENTS, parseQuery('ballet zzzqqq', now), now);
  assert.equal(out.relaxed, true);
  assert.equal(out.results[0]!.event.id, 'swan-lake');
});

test('removing a chip cuts its words out of the query', () => {
  const q = parseQuery('free jazz in Vake tomorrow', now);
  const district = q.chips.find((c) => c.kind === 'district')!;
  assert.equal(removeChip(q.raw, district), 'free jazz tomorrow');
});

test('booking links are https, and free events are never sold as tickets', () => {
  for (const e of EVENTS) {
    if (!e.booking) continue;
    assert.ok(e.booking.url.startsWith('https://'), e.id);
    if (e.priceGel === 0) assert.notEqual(e.booking.kind, 'tickets', e.id);
  }
});

test('an event with several sessions matches a date filter on any of them', () => {
  const saturday = parseQuery('saturday', now);
  const event = { ...EVENTS.find((e) => e.id === 'saperavi-after-dark')!, id: 'multi', moreStarts: ['2026-12-12T20:00:00+04:00'] };
  const base = { ...event, moreStarts: undefined };
  assert.equal(searchEvents([base], saturday, now).results.length, 0);
  assert.equal(searchEvents([event], saturday, now).results.length, 1);
  // The time of day applies to the session that matched: 20:00 is evening, not morning.
  assert.equal(searchEvents([event], parseQuery('saturday morning', now), now).results.length, 0);
  assert.equal(searchEvents([event], parseQuery('saturday evening', now), now).results.length, 1);
});

test('events with an unknown price or district are never "free", "cheap" or in a district', () => {
  const unknown = { ...EVENTS[0]!, id: 'unknown', priceGel: null, district: undefined };
  const out = (q: string) => searchEvents([unknown], parseQuery(q, now), now).results.length;
  assert.equal(out('free'), 0);
  assert.equal(out('under 50 lari'), 0);
  assert.equal(out('in Vera'), 0);
  assert.equal(out(''), 1);
});
