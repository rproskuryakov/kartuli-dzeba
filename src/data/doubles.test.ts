import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listings, rowsToListings, type EventRow } from './db-events.ts';
import { groupListings, programmes, sameEvent } from './doubles.ts';
import type { TbilisiEvent } from './events.ts';

const ev = (title: string, venue: string, over: Partial<TbilisiEvent> = {}): TbilisiEvent => ({
  id: title, title, venue, categories: [], tags: [], start: '2026-12-27T12:00:00+04:00', priceGel: null, description: '', ...over,
});
const same = (a: [string, string], b: [string, string]) => sameEvent(ev(...a), ev(...b)) && sameEvent(ev(...b), ev(...a));

test('one event in the words of different sources', () => {
  for (const [a, b] of [
    [['Big Christmas Market at the Biltmore Hotel', 'The Biltmore Tbilisi Hotel'], ['Grand Christmas Market at the Biltmore Hotel', 'The Biltmore Hotel Tbilisi']],
    [['Suspect', 'SIGMA Bar'], ['Suspect at Sigma', 'SIGMA Bar']],
    [['Christmas Eve', 'Nilo Restaurant'], ['Christmas Eve at NILO', 'nilo.tbilisi']],
    [['Melodies of the Vera District', 'Sokhumi State Drama Theatre'], ['Melodies of the Vera Quarter', 'Sukhumi State Drama Theatre']],
    [['KIRAME', 'Academy – Tbilisi'], ['KIRAME - ACADEMY – TBILISI', 'ACADEMY - TBILISI']],
  ] as [[string, string], [string, string]][]) assert.ok(same(a, b), `${a} / ${b}`);
  assert.ok(sameEvent(ev('Stalker', 'Liberty Theatre', { titleKa: 'სტალკერი' }), ev('სტალკერი', 'Liberty Theater')));
});

test('different events at the same hour stay apart', () => {
  for (const [a, b] of [
    // One hotel, two parties.
    [["New Year's Eve – ABBA RING", 'Pullman Tbilisi Axis Towers'], ["New Year's Eve party at Weather Report Sky Bar", 'Weather Report Sky Bar, Pullman Tbilisi Axis Towers']],
    [['Sparkle New Year', 'Lisi Event Hall'], ['Celebrate the New Year', 'Tao Event Hall']],
    [['The Robbers – Marjanishvili Theatre', 'Marjanishvili Theatre – Main Stage'], ['Pirosmani – Marjanishvili Theatre', 'Marjanishvili Theatre']],
    [['Ceramics Workshop', 'Nari Studio'], ['Ceramics Workshop for Children', 'Nari Studio']],
    [['Imaginarium Vol 1', 'Paper Box'], ['Imaginarium Vol 2', 'Paper Box']],
    [['Jazz', ''], ['Jazz', '']],
  ] as [[string, string], [string, string]][]) assert.ok(!same(a, b), `${a} / ${b}`);
});

const grouped = (events: TbilisiEvent[], a: string, b: string, alone?: Set<string>) => {
  const g = groupListings(events, [], alone);
  return g.get(a) === g.get(b);
};

test('listings must share a session; one with only a date joins one that day', () => {
  const a = ev('a', 'Loco Park', { title: 'Keinemusik: Adam Port', start: '2027-03-20T21:00:00+04:00' });
  const b = ev('b', 'Loco Park', { title: 'Adam Port and Keinemusik', start: '2027-03-20T22:00:00+04:00' });
  assert.ok(!grouped([a, b], 'a', 'b'));
  assert.ok(grouped([a, { ...b, moreStarts: [a.start] }], 'a', 'b'));
  const day = { ...b, allDay: true, start: '2027-03-20T05:00:00+04:00', end: '2027-03-20T23:59:00+04:00' };
  assert.ok(grouped([a, day], 'a', 'b'));
  assert.ok(!grouped([a, { ...day, start: '2027-03-21T05:00:00+04:00', end: '2027-03-21T23:59:00+04:00' }], 'a', 'b'));
  assert.ok(!grouped([a, { ...day, end: '2027-03-25T23:59:00+04:00' }], 'a', 'b'), 'a run of days is not a session');
});

test("a page with a venue's whole programme is none of its events", () => {
  const row = (id: number, title: string, day: number, url = 'https://tkt.ge/club'): EventRow => ({
    id, source: 's', source_id: String(id), url, title_en: title, title_ka: null, title_ru: null, categories: [], starts_at: `2026-12-${day}T17:00:00Z`, ends_at: null,
    venue_en: 'Tatuza', venue_ka: null, venue_ru: null, district: null, price_min_gel: null, sold_out: false, image_url: null,
  });
  const rows = [row(1, 'Muriel Quartet', 20), row(2, 'Zura Trio', 21), row(3, 'Muriel Quartet', 20, 'https://keen.events/m'), row(4, 'Niko', 20, 'https://t.ge/n'), row(5, 'Niko (Premiere)', 21, 'https://t.ge/n')];
  const ids = listings(rows);
  const alone = programmes(rows, ids);
  assert.deepEqual([...alone], ['tkt-club']);
  const events = rowsToListings(rows, new Date(0), ids).map((l) => l.event);
  assert.ok(!grouped(events, 'tkt-club', 'keen-m', alone));
});
