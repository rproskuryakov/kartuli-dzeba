import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EVENTS } from '../data/events.ts';
import { eventJsonLd, eventPath, eventSummary, jsonLdScript } from './seo.ts';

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

test('unknown price gives no offer; sold out is marked', () => {
  const e = { ...EVENTS[0]!, priceGel: null };
  assert.equal((eventJsonLd(e, site) as any).offers, undefined);
  const sold = eventJsonLd({ ...EVENTS[0]!, priceGel: 20, soldOut: true }, site) as any;
  assert.equal(sold.offers.availability, 'https://schema.org/SoldOut');
});

test('summary states place, time zone and price', () => {
  const text = eventSummary({ ...EVENTS[0]!, priceGel: 0 });
  assert.match(text, /Tbilisi time/);
  assert.match(text, /Free entry/);
});

test('JSON-LD cannot close its script element', () => {
  assert.ok(!jsonLdScript({ a: '</script>' }).includes('<'));
});
