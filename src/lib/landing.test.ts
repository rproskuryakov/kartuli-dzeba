import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EVENTS } from '../data/events.ts';
import { districtSlug, landingPages } from './landing.ts';

const pages = landingPages(EVENTS);

test('only categories and districts with events get a page', () => {
  assert.ok(pages.length > 0);
  for (const p of pages) assert.ok(p.events.length > 0);
});

test('every page lists soonest first and only its own events', () => {
  for (const p of pages) {
    const starts = p.events.map((e) => e.start);
    assert.deepEqual(starts, [...starts].sort());
    for (const e of p.events) {
      if (p.kind === 'category') assert.ok(e.categories.some((c) => c === p.slug));
      else assert.equal(districtSlug(e.district!), p.slug);
    }
  }
});

test('paths are unique and district slugs are URL-safe', () => {
  assert.equal(new Set(pages.map((p) => p.path)).size, pages.length);
  assert.equal(districtSlug('Old Tbilisi'), 'old-tbilisi');
});
