import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { EventRow } from './db-events.ts';
import { loadFeed } from './feed.ts';
import type { SanityEventDoc } from './sanity-events.ts';

const row = (id: number, page: string, day: string, over: Partial<EventRow> = {}): EventRow => ({
  id, source: 'tkt.ge', source_id: String(id), url: `https://tkt.ge/${page}`,
  title_en: 'Ceramics', title_ka: null, title_ru: null, categories: ['art'],
  starts_at: `2026-${day}T15:00:00Z`, ends_at: null, venue_en: 'Studio', venue_ka: null, venue_ru: null,
  district: null, price_min_gel: null, sold_out: false, image_url: null,
  first_seen_at: `2026-12-01T00:00:0${id}Z`, last_seen_at: `2026-${day}T00:00:00Z`, ...over,
});
/** The feed on a December day, as if a crawl had just seen everything still to come. */
async function on(day: number, rows: EventRow[], docs: SanityEventDoc[] = []) {
  const clock = new Date(Date.UTC(2026, 11, day, 8));
  const other = row(9, 'other', '12-30', { title_en: 'Other', starts_at: '2027-12-30T15:00:00Z' });
  const seen = [...rows, other].map((r) => {
    if (r.last_seen_at === 'gone') return { ...r, last_seen_at: '2026-12-02T00:00:00Z' };
    return new Date(r.starts_at) > clock ? { ...r, last_seen_at: clock } : r;
  });
  const f = await loadFeed({ EVENTS_SOURCE: 'postgres' }, { clock: () => clock, query: async () => seen, sanityEvents: async () => docs });
  const show = (l: typeof f.events) => l.filter((e) => e.title !== 'Other').map((e) => [e.id, ...(e.aliases ?? [])]);
  const all = [...f.events, ...f.ended].flatMap((e) => [e.id, ...(e.aliases ?? [])]);
  assert.equal(new Set(all).size, all.length, 'every address belongs to one event');
  return { live: show(f.events), ended: show(f.ended), f };
}

test('a page stays after its event, for 90 days, without being listed', async () => {
  const rows = [row(1, 'a', '12-12')];
  assert.deepEqual((await on(12, rows)).live, [['tkt-a']]);
  const after = await on(13, rows);
  assert.deepEqual([after.live, after.ended], [[], [['tkt-a']]]);
  assert.deepEqual((await on(12 + 89, rows)).ended, [['tkt-a']]);
  assert.deepEqual((await on(12 + 92, rows)).ended, []);
});

test('a repeating event keeps one address as its dates pass, and after the last', async () => {
  // The listing seen first is for neither the first nor the last date.
  const rows = [row(2, 'a', '12-12'), row(1, 'b', '12-14'), row(3, 'c', '12-16')];
  for (const day of [11, 13, 15]) {
    const { live, ended } = await on(day, rows);
    assert.equal(live[0]![0], 'tkt-b', `on the ${day}th`);
    assert.deepEqual(live[0]!.slice().sort(), ['tkt-a', 'tkt-b', 'tkt-c']);
    assert.deepEqual(ended, []);
  }
  assert.deepEqual((await on(17, rows)).ended.map((e) => [e[0], e.length]), [['tkt-b', 3]]);
});

test('an address outlives the 90 days while its event goes on, but other old ones do not', async () => {
  const rows = [row(1, 'a', '06-01'), row(2, 'b', '06-08'), row(3, 'c', '12-16')];
  assert.deepEqual((await on(10, rows)).live, [['tkt-a', 'tkt-c']]);
});

test('one event from two sellers keeps its address when the better listing changes', async () => {
  const seller = (price: string | null) => row(2, 'b', '12-12', { source: 'biletebi.ge', url: 'https://biletebi.ge/b', venue_en: 'The Studio', price_min_gel: price });
  for (const price of [null, '40']) assert.deepEqual((await on(10, [row(1, 'a', '12-12'), seller(price)])).live, [['tkt-a', 'biletebi-b']]);
});

test('two listings with one page address keep their ids when the first is over', async () => {
  const rows = [row(1, 'x?s=1', '12-12'), row(2, 'x?s=2', '12-14', { title_en: 'Second' })];
  assert.deepEqual((await on(10, rows)).live, [['tkt-x'], ['tkt-x-2']]);
  assert.deepEqual((await on(13, rows)).live, [['tkt-x-2']]);
});

test('an event its source took down long before the date is not said to have taken place', async () => {
  const rows = [row(1, 'a', '12-20', { last_seen_at: 'gone' })];
  assert.deepEqual((await on(10, rows)).live, []);
  assert.deepEqual((await on(21, [row(1, 'a', '12-20', { last_seen_at: '2026-12-02T00:00:00Z' })])).ended, []);
});

test('a Studio event that replaces a crawled one takes over its address, and ends like the rest', async () => {
  const doc: SanityEventDoc = { _id: 'k', _createdAt: '2026-12-05T00:00:00Z', title: 'Ceramics, corrected', start: '2026-12-12T15:00:00Z', venue: 'Studio', sourceUrl: 'https://tkt.ge/a' };
  const rows = [row(1, 'a', '12-12')];
  const before = await on(10, rows, [doc]);
  assert.deepEqual(before.live, [['tkt-a', 'sanity-k']]);
  assert.equal(before.f.events[0]!.title, 'Ceramics, corrected');
  assert.deepEqual((await on(13, rows, [doc])).ended, [['tkt-a', 'sanity-k']]);
});

test('listings worded differently are one event at one address, also once their shared date is over', async () => {
  const other = { source: 'keen.events', title_en: 'Ceramics (premiere)', venue_en: 'Studio Tbilisi' };
  const rows = [row(1, 'b', '12-12', other), row(2, 'a', '12-12'), row(3, 'a', '12-16')];
  const before = await on(10, rows);
  assert.deepEqual(before.live, [['tkt-b', 'tkt-a']]);
  assert.deepEqual(before.f.events[0]!.moreStarts, ['2026-12-16T19:00:00+04:00']);
  assert.deepEqual((await on(13, rows)).live, [['tkt-b', 'tkt-a']]);
  assert.deepEqual((await on(17, rows)).ended, [['tkt-b', 'tkt-a']]);
});

test('a listing without an hour adds its page but not its date', async () => {
  const day = { source: 'keen.events', all_day: true, starts_at: '2026-12-12T01:00:00Z', ends_at: '2026-12-12T19:59:00Z' };
  const { f, live } = await on(10, [row(1, 'b', '12-12', day), row(2, 'a', '12-12')]);
  assert.deepEqual(live, [['tkt-b', 'tkt-a']]);
  const e = f.events.find((x) => x.id === 'tkt-b')!;
  assert.deepEqual([e.start, e.moreStarts, e.allDay], ['2026-12-12T19:00:00+04:00', undefined, undefined]);
});

test('a listing keeps its address when its link changes, and books at the new one', async () => {
  const first_url = 'https://tkt.ge/en/show/7/old-name';
  // The second session was first stored while only the Georgian page loaded.
  const rows = [
    row(1, 'show/7/new-name', '12-12', { first_url }),
    row(2, 'show/7/new-name', '12-14', { first_url: 'https://tkt.ge/show/7/old-name' }),
    row(3, 'show/7/new-name', '12-16', { first_url }),
  ];
  for (const day of [10, 13, 15]) {
    const { live, f } = await on(day, rows);
    assert.deepEqual(live, [['tkt-en-show-7-old-name', 'tkt-show-7-old-name']], `on the ${day}th`);
    assert.equal(f.events[0]!.booking!.url, 'https://tkt.ge/show/7/new-name');
  }
});
