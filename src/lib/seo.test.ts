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

test('an offer needs a known price; sold out is marked', () => {
  assert.equal((eventJsonLd({ ...EVENTS[0]!, priceGel: null }, site) as any).offers, undefined);
  const free = (eventJsonLd({ ...EVENTS[0]!, priceGel: 0 }, site) as any).offers;
  assert.equal(free.price, 0);
  assert.equal(free.priceCurrency, 'GEL');
  const sold = eventJsonLd({ ...EVENTS[0]!, priceGel: 20, soldOut: true }, site) as any;
  assert.equal(sold.offers.availability, 'https://schema.org/SoldOut');
});

test('organizer is marked up only with a website we know', () => {
  const e = { ...EVENTS[0]!, organizer: 'Cavea Cinemas' };
  assert.deepEqual((eventJsonLd(e, site) as any).organizer, { '@type': 'Organization', name: 'Cavea Cinemas', url: 'https://cavea.ge/' });
  assert.equal((eventJsonLd({ ...e, organizer: 'Basti-bubu' }, site) as any).organizer, undefined);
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
