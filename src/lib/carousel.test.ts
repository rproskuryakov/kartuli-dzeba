import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCaption, buildSlides, cleanVenue } from './carousel.ts';
import type { FeedEvent, Pick } from './digest.ts';

const ev = (title: string, over: Partial<FeedEvent> = {}): FeedEvent => ({
  title, start: '2026-12-11T17:30:00Z', venue: 'Venue', categories: ['music'], priceGel: 20, soldOut: false, url: 'https://x/e', ...over,
});
const pick = (title: string, at = '2026-12-11T17:30:00Z', over: Partial<FeedEvent> = {}): Pick => ({ event: ev(title, over), at: new Date(at) });
const NOW = new Date('2026-12-11T08:00:00Z');

test('cleanVenue drops a street address but keeps real names', () => {
  assert.equal(cleanVenue('1984 Jazz Club - 37 Rustaveli Avenue'), '1984 Jazz Club');
  assert.equal(cleanVenue('Bassiani'), 'Bassiani');
  assert.equal(cleanVenue('Cafe - Bar'), 'Cafe - Bar');
});

test('slides: cover, three events per list slide, closing slide', () => {
  const picks = Array.from({ length: 7 }, (_, i) => pick(`Event ${i}`));
  const slides = buildSlides('today', picks, NOW);
  assert.deepEqual(slides.map((s) => s.kind), ['cover', 'list', 'list', 'list', 'outro']);
  const lists = slides.filter((s) => s.kind === 'list');
  assert.deepEqual(lists.map((s) => s.rows.length), [3, 3, 1]);
  assert.equal(slides[0].kind === 'cover' && slides[0].count, 7);
});

test('slides: no picks, no slides; at most ten for the maximum weekend digest', () => {
  assert.deepEqual(buildSlides('today', [], NOW), []);
  assert.ok(buildSlides('weekend', Array.from({ length: 10 }, (_, i) => pick(`E${i}`)), NOW).length <= 10);
});

test('rows show Tbilisi time, with the day only for weekends, and skip unknown prices', () => {
  const p = pick('Jazz', '2026-12-11T17:30:00Z', { priceGel: null, district: 'Sololaki' });
  const today = buildSlides('today', [p], NOW)[1];
  const weekend = buildSlides('weekend', [p], NOW)[1];
  assert.ok(today.kind === 'list' && today.rows[0].label === 'MUSIC · 21:30');
  assert.ok(weekend.kind === 'list' && weekend.rows[0].label === 'MUSIC · Fri 11 Dec · 21:30');
  assert.ok(today.kind === 'list' && today.rows[0].meta === 'Venue · Sololaki');
});

test('weekend cover names the days', () => {
  const cover = buildSlides('weekend', [pick('A')], NOW)[0];
  assert.ok(cover.kind === 'cover' && cover.sub === 'Fri 11 Dec – Sun 13 Dec');
});

test('caption lists every pick and mentions the handle only when given', () => {
  const picks = [pick('Jazz night', '2026-12-11T17:30:00Z', { venue: 'Club - 5 Main St', priceGel: 0 })];
  const c = buildCaption('today', picks, NOW, 'https://www.kartulidzeba.app');
  assert.match(c, /🎵 21:30 – Jazz night @ Club \(Free\)/);
  assert.match(c, /www\.kartulidzeba\.app/);
  assert.doesNotMatch(c, /Follow/);
  assert.doesNotMatch(c, /\n\n\n/);
  assert.match(buildCaption('today', picks, NOW, 'https://x.app', '@h'), /Follow @h/);
});
