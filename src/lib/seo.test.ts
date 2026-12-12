import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EVENTS } from '../data/events.ts';
import { MOCK_NOW } from '../data/events.ts';
import { collectionJsonLd, eventJsonLd, eventPath, eventSummary, homeSummary, jsonLdScript } from './seo.ts';

const site = 'https://example.org';

test('event JSON-LD has the fields Google requires', () => {
  const e = EVENTS[0]!;
  const ld = eventJsonLd(e, site) as any;
  assert.equal(ld['@type'], 'Event');
  assert.equal(ld.name, e.title);
  assert.equal(ld.startDate, e.start);
  assert.equal(ld.location.name, e.venue);
  assert.equal(ld.url, `https://example.org${eventPath(e)}`);
});

test('unknown price without booking gives no offer; a booking link gives a priceless one; sold out is marked', () => {
  const e = { ...EVENTS[0]!, priceGel: null, booking: undefined };
  assert.equal((eventJsonLd(e, site) as any).offers, undefined);
  const b = { ...EVENTS[0]!, priceGel: null, booking: { kind: 'tickets' as const, url: 'https://t.example/x' } };
  const o = (eventJsonLd(b, site) as any).offers;
  assert.equal(o.url, 'https://t.example/x');
  assert.equal(o.price, undefined);
  const sold = eventJsonLd({ ...EVENTS[0]!, priceGel: 20, soldOut: true }, site) as any;
  assert.equal(sold.offers.availability, 'https://schema.org/SoldOut');
});

test('organizer is marked up when known, with a url only for websites we know', () => {
  const e = { ...EVENTS[0]!, organizer: 'Cavea Cinemas' };
  assert.equal((eventJsonLd(e, site) as any).organizer.url, 'https://cavea.ge/');
  assert.deepEqual((eventJsonLd({ ...e, organizer: 'Basti-bubu' }, site) as any).organizer, { '@type': 'Organization', name: 'Basti-bubu' });
});

test('with several sessions endDate is the end of the next one', () => {
  const e = { ...EVENTS[0]!, end: undefined, nextEnd: '2026-12-12T22:00:00+04:00' };
  assert.equal((eventJsonLd(e, site) as any).endDate, e.nextEnd);
});

test('an event without a picture gets its title card as the image', () => {
  const e = { ...EVENTS[0]!, image: undefined };
  assert.deepEqual((eventJsonLd(e, site) as any).image, [new URL(`/events/${e.id}.png`, site).href]);
});


test('summary states place, time zone and price', () => {
  const text = eventSummary({ ...EVENTS[0]!, priceGel: 0 });
  assert.match(text, /Tbilisi time/);
  assert.match(text, /Free entry/);
});

test('JSON-LD cannot close its script element', () => {
  assert.ok(!jsonLdScript({ a: '</script>' }).includes('<'));
});

test('free events are marked accessible for free', () => {
  assert.equal((eventJsonLd({ ...EVENTS[0]!, priceGel: 0 }, site) as any).isAccessibleForFree, true);
  assert.equal((eventJsonLd({ ...EVENTS[0]!, priceGel: 20 }, site) as any).isAccessibleForFree, undefined);
});

test('home summary states true counts and fits a meta description', () => {
  const { description, glance } = homeSummary(EVENTS, new Date(MOCK_NOW));
  assert.ok(description.startsWith(`${EVENTS.length} upcoming events in Tbilisi`));
  assert.ok(description.length <= 200);
  assert.ok(glance.includes(`${EVENTS.length} upcoming events`));
  assert.match(glance, /Tbilisi time/);
  assert.match(homeSummary([], new Date(MOCK_NOW)).glance, /No upcoming events/);
});

test('collection JSON-LD carries the refresh time', () => {
  assert.equal((collectionJsonLd(site, 'n', 'd', '2026-12-10T10:00:00Z') as any).dateModified, '2026-12-10T10:00:00Z');
});
