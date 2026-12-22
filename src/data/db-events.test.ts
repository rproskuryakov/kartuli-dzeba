import type { TbilisiEvent } from './events.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickFeatured, rowsToEvents, tbilisiIso, type EventRow, foldRepeats } from './db-events.ts';
import { EVENTS_SQL, loadFeed } from './feed.ts';
import { EVENTS, MOCK_NOW } from './events.ts';

const now = new Date('2026-12-10T12:00:00+04:00');

function row(over: Partial<EventRow> = {}): EventRow {
  return {
    id: 1, source: 'tkt.ge', source_id: 'show/1#1', url: 'https://tkt.ge/en/show/1/keto-and-kote',
    title_en: 'Keto and Kote', title_ka: 'ქეთო და კოტე', title_ru: null, categories: ['theatre', 'music'],
    starts_at: '2026-12-12T15:00:00Z', ends_at: null, venue_en: 'Tbilisi Opera and Ballet Theatre',
    venue_ka: null, venue_ru: null, district: null, price_min_gel: '20.00', sold_out: false,
    image_url: 'https://static.example/k.jpg', ...over,
  };
}

test('a row becomes an event, with Tbilisi times and the price as a number', () => {
  const [e] = rowsToEvents([row()], now);
  assert.equal(e!.id, 'tkt-en-show-1-keto-and-kote');
  assert.equal(e!.start, '2026-12-12T19:00:00+04:00');
  assert.equal(e!.priceGel, 20);
  assert.equal(e!.titleKa, 'ქეთო და კოტე');
  assert.deepEqual(e!.categories, ['theatre', 'music']);
  assert.equal(e!.district, 'Mtatsminda'); // a venue we know
  assert.deepEqual(e!.booking, { kind: 'tickets', url: 'https://tkt.ge/en/show/1/keto-and-kote' });
  assert.deepEqual(e!.image, { url: 'https://static.example/k.jpg', alt: '' });
});

test('sessions of one page become one event: the next session, the rest in moreStarts', () => {
  const rows = [
    row({ id: 3, starts_at: '2026-12-20T15:00:00Z', price_min_gel: '30' }),
    row({ id: 2, starts_at: '2026-12-09T15:00:00Z' }), // already over
    row({ id: 1, starts_at: '2026-12-12T15:00:00Z', price_min_gel: '20' }),
    row({ id: 4, source_id: 'x', url: 'https://tkt.ge/en/show/2/other', title_en: 'Other', starts_at: '2026-12-11T15:00:00Z' }),
  ];
  const events = rowsToEvents(rows, now);
  assert.deepEqual(events.map((e) => e.title), ['Other', 'Keto and Kote']);
  const keto = events[1]!;
  assert.equal(keto.start, '2026-12-12T19:00:00+04:00');
  assert.deepEqual(keto.moreStarts, ['2026-12-20T19:00:00+04:00']);
  assert.equal(keto.priceGel, 20); // the cheapest upcoming
});

test('missing information stays missing', () => {
  const [e] = rowsToEvents([row({ price_min_gel: null, categories: ['unknown'], title_ka: null, image_url: null, venue_en: 'Paper Box Bar' })], now);
  assert.equal(e!.priceGel, null);
  assert.deepEqual(e!.categories, []);
  assert.equal(e!.district, undefined);
  assert.equal(e!.titleKa, undefined);
  assert.equal(e!.image, undefined);
  assert.equal(e!.description, '');
});

test('only an event with every upcoming session sold out is sold out', () => {
  const sold = rowsToEvents([row({ sold_out: true }), row({ id: 2, starts_at: '2026-12-13T15:00:00Z', sold_out: true })], now);
  assert.equal(sold[0]!.soldOut, true);
  const partly = rowsToEvents([row({ sold_out: true }), row({ id: 2, starts_at: '2026-12-13T15:00:00Z' })], now);
  assert.equal(partly[0]!.soldOut, undefined);
});

test('a multi-day run keeps its end; an event running now is still listed', () => {
  const [run] = rowsToEvents([row({ starts_at: '2026-12-01T08:00:00Z', ends_at: '2026-12-31T16:00:00Z' })], now);
  assert.equal(run!.end, '2026-12-31T20:00:00+04:00');
  assert.equal(rowsToEvents([row({ starts_at: '2026-12-10T06:00:00Z' })], now).length, 1); // began 10:00, runs three hours: still on at noon
});

test('ids are URL-safe and unique', () => {
  const events = rowsToEvents(
    [row({ id: 1, url: 'https://biletebi.ge/en/concerts/Opera Lela?x=1' }), row({ id: 2, source: 'b', title_en: 'Other', title_ka: null, url: 'https://biletebi.ge/en/concerts/Opera Lela?x=2' })],
    now,
  );
  assert.equal(new Set(events.map((e) => e.id)).size, 2);
  for (const e of events) assert.match(e.id, /^[a-z0-9-]+$/);
});

test('featured picks the soonest events with pictures, one per title', () => {
  const mk = (n: number, over: Partial<EventRow> = {}) =>
    row({ id: n, url: `https://tkt.ge/en/show/${n}/x`, title_en: `Show ${n}`, starts_at: `2026-12-${10 + n}T15:00:00Z`, ...over });
  const events = pickFeatured(
    rowsToEvents([mk(1, { image_url: null }), mk(2), mk(3, { title_en: 'Show 2' }), mk(4, { sold_out: true }), mk(5)], now),
    2,
  );
  assert.deepEqual(events.filter((e) => e.featured).map((e) => e.title), ['Show 2', 'Show 5']);
});

test('one event sold by two sellers is one card, with the better listing and what the other adds', () => {
  const tkt = row({ id: 1, title_en: 'Brazilian Night at NILO', title_ka: null, price_min_gel: null, image_url: 'https://static.example/t.jpg' });
  const biletebi = row({
    id: 2, source: 'biletebi.ge', url: 'https://biletebi.ge/en/concerts/cleo-at-nilo',
    title_en: 'Brazilian night — at NILO!', title_ka: 'ბრაზილიური ღამე', price_min_gel: '40', image_url: null,
  });
  const events = rowsToEvents([tkt, biletebi], now);
  assert.equal(events.length, 1);
  const [e] = events;
  assert.equal(e!.booking!.url, 'https://biletebi.ge/en/concerts/cleo-at-nilo'); // has the price
  assert.equal(e!.priceGel, 40);
  assert.deepEqual(e!.image, { url: 'https://static.example/t.jpg', alt: '' }); // from the other listing
  assert.equal(e!.titleKa, 'ბრაზილიური ღამე');
});

test('same title and time from the same seller, or different times, are not merged', () => {
  const a = row({ id: 1 });
  const b = row({ id: 2, url: 'https://tkt.ge/en/show/9/other' });
  assert.equal(rowsToEvents([a, b], now).length, 2);
  const c = row({ id: 3, source: 'biletebi.ge', url: 'https://biletebi.ge/en/x', starts_at: '2026-12-13T15:00:00Z' });
  assert.equal(rowsToEvents([a, c], now).length, 2);
});

test('tbilisiIso formats in UTC+4', () => {
  assert.equal(tbilisiIso(new Date('2026-12-31T20:30:00Z')), '2027-01-01T00:30:00+04:00');
});

test('fixtures are the default feed, on the mock clock', async () => {
  const f = await loadFeed({});
  assert.equal(f.events, EVENTS);
  assert.deepEqual([f.now, f.live], [MOCK_NOW, false]);
});

test('postgres feed queries with the clock and fails rather than build without crawled events', async () => {
  const calls: unknown[][] = [];
  const f = await loadFeed(
    { EVENTS_SOURCE: 'postgres' },
    { clock: () => now, sanityEvents: async () => [], query: async (sql, params) => (calls.push([sql, params]), [row()]) },
  );
  assert.equal(f.live, true);
  assert.equal(f.events.length, 1);
  assert.equal(f.events[0]!.featured, true);
  assert.deepEqual(calls[0], [EVENTS_SQL, [new Date('2026-09-11T12:00:00+04:00')]]);
  await assert.rejects(loadFeed({ EVENTS_SOURCE: 'postgres' }, { clock: () => now, sanityEvents: async () => [], query: async () => [] }), /No crawled events/);
  // Studio events alone don't make up for a crawl that stopped.
  const studio = [{ _id: 'a', title: 'Lecture', start: '2026-12-12T19:00:00+04:00', venue: 'Auditoria' }];
  await assert.rejects(loadFeed({ EVENTS_SOURCE: 'postgres' }, { clock: () => now, sanityEvents: async () => studio, query: async () => [] }), /No crawled events/);
  await assert.rejects(loadFeed({ EVENTS_SOURCE: 'sqlite' }), /must be/);
});

const listing = (id: string, start: string, extra: Partial<TbilisiEvent> = {}): TbilisiEvent => ({
  id,
  title: 'Ceramics Workshop',
  categories: [],
  tags: [],
  venue: 'Nari Studio',
  start,
  priceGel: null,
  description: '',
  booking: { kind: 'tickets', url: `https://example.com/${id}` },
  ...extra,
});

test('listings of one title at one venue are one event with all their dates', () => {
  const other = listing('other', '2026-12-13T12:00:00+04:00', { venue: 'Elsewhere' });
  const out = foldRepeats([
    listing('a', '2026-12-12T14:00:00+04:00', { soldOut: true }),
    other,
    listing('b', '2026-12-14T14:00:00+04:00', { title: 'Ceramics workshop!', priceGel: 60, categories: ['art'] }),
    listing('c', '2026-12-16T14:00:00+04:00', { priceGel: 50 }),
  ]);
  assert.deepEqual(out.map((e) => e.id), ['a', 'other']);
  assert.equal(out[1], other);
  const e = out[0]!;
  assert.deepEqual(e.moreStarts, ['2026-12-14T14:00:00+04:00', '2026-12-16T14:00:00+04:00']);
  assert.deepEqual(e.aliases, ['b', 'c']);
  assert.equal(e.priceGel, 50);
  assert.equal(e.soldOut, undefined);
  assert.deepEqual(e.categories, ['art']);
  assert.deepEqual(e.sessionUrls, {
    '2026-12-14T14:00:00+04:00': 'https://example.com/b',
    '2026-12-16T14:00:00+04:00': 'https://example.com/c',
  });
});

test('the same start listed twice is one date, and keeps its end', () => {
  const at = '2026-12-12T14:00:00+04:00';
  const [e] = foldRepeats([listing('a', at, { end: '2026-12-12T16:00:00+04:00' }), listing('b', at)]);
  assert.equal(e!.moreStarts, undefined);
  assert.equal(e!.end, '2026-12-12T16:00:00+04:00');
});

test('runs of days are not folded', () => {
  const runs = [
    listing('a', '2026-12-12T05:00:00+04:00', { allDay: true }),
    listing('b', '2026-12-19T05:00:00+04:00', { allDay: true }),
  ];
  assert.deepEqual(foldRepeats(runs), runs);
});
