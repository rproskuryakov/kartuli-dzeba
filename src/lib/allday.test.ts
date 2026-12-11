import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rowsToEvents, type EventRow } from '../data/db-events.ts';
import { sanityToEvents } from '../data/sanity-events.ts';
import type { TbilisiEvent } from '../data/events.ts';
import { googleCalendarUrl, toIcs } from './calendar.ts';
import { cardMeta, endLabel, startLabel, timeLabel } from './format.ts';
import { eventJsonLd } from './seo.ts';
import { parseQuery, searchEvents } from './search.ts';

const now = new Date('2026-12-10T12:00:00+04:00');

// A market on 12–13 December: 05:00 on the first day to 23:59 on the last (TbilisiEvent.allDay).
const fair: TbilisiEvent = {
  id: 'fair', title: 'Craft Fair', categories: ['market'], tags: [], venue: 'Sheraton', priceGel: null, description: '',
  start: '2026-12-12T05:00:00+04:00', end: '2026-12-13T23:59:00+04:00', allDay: true,
};
const oneDay: TbilisiEvent = { ...fair, id: 'one', start: '2026-12-12T05:00:00+04:00', end: '2026-12-12T23:59:00+04:00' };

test('an all-day event shows no clock time', () => {
  assert.equal(startLabel(oneDay), 'All day');
  assert.equal(timeLabel(oneDay), 'All day');
  assert.equal(endLabel(oneDay), '');
  assert.equal(cardMeta(oneDay, 'Sheraton'), '12 Dec · Sheraton');
});

test('a several-day all-day event names its last day', () => {
  assert.equal(startLabel(fair), 'All day');
  assert.equal(timeLabel(fair), 'Until 13 Dec');
  assert.equal(cardMeta(fair, 'Sheraton'), '12 Dec · until 13 Dec · Sheraton');
});

test('calendar exports use dates, with the end day exclusive', () => {
  const ics = toIcs(fair, now);
  assert.match(ics, /DTSTART;VALUE=DATE:20261212\r\n/);
  assert.match(ics, /DTEND;VALUE=DATE:20261214\r\n/);
  assert.match(googleCalendarUrl(oneDay), /dates=20261212%2F20261213/);
});

test('JSON-LD gives dates only', () => {
  const ld = eventJsonLd(fair, 'https://example.com');
  assert.equal(ld.startDate, '2026-12-12');
  assert.equal(ld.endDate, '2026-12-13');
});

test('date filters find an all-day event on each of its days, and not the day after', () => {
  const found = (q: string) => searchEvents([fair], parseQuery(q, now), now).results.length;
  assert.equal(found('on 13 december'), 1);
  assert.equal(found('on 14 december'), 0);
  assert.equal(found('on 11 december'), 0);
});

test('a database row with all_day becomes an all-day event', () => {
  const row: EventRow = {
    id: 1, source: 'mytbilisi.ge', source_id: 'fair', url: 'https://mytbilisi.ge/events/fair', title_en: 'Craft Fair',
    title_ka: null, title_ru: null, categories: ['market'], starts_at: '2026-12-12T01:00:00Z', ends_at: '2026-12-13T19:59:00Z',
    all_day: true, venue_en: 'Sheraton', venue_ka: null, venue_ru: null, district: null, price_min_gel: null, sold_out: false, image_url: null,
  };
  const [e] = rowsToEvents([row], now);
  assert.equal(e!.allDay, true);
  assert.equal(e!.start, '2026-12-12T05:00:00+04:00');
  assert.equal(e!.end, '2026-12-13T23:59:00+04:00');
});

test('a Studio document marked all day keeps its dates and drops the clock', () => {
  const [out] = sanityToEvents([{ _id: 'x', title: 'Wine Fest', venue: 'Marani', start: '2026-12-19T18:30:00+04:00', end: '2026-12-20T02:00:00+04:00', allDay: true }], now);
  assert.equal(out!.event.allDay, true);
  assert.equal(out!.event.start, '2026-12-19T05:00:00+04:00');
  assert.equal(out!.event.end, '2026-12-20T23:59:00+04:00');
});
