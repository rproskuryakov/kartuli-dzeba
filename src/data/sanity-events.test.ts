import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeSanityEvents, sanityToEvents, type SanityEventDoc } from './sanity-events.ts';
import type { TbilisiEvent } from './events.ts';

const NOW = new Date('2026-12-10T12:00:00Z');
const doc = (over: Partial<SanityEventDoc> = {}): SanityEventDoc => ({
  _id: 'abc.123',
  title: 'Jazz night',
  start: '2026-12-12T16:00:00.000Z',
  venue: 'Kvarts',
  placement: 'main',
  ...over,
});

test('maps a document to an event in Tbilisi time', () => {
  const [{ event }] = sanityToEvents([doc({ placement: 'featured', district: 'Vera', priceGel: 0 })], NOW);
  assert.equal(event.id, 'sanity-abc-123');
  assert.equal(event.start, '2026-12-12T20:00:00+04:00');
  assert.equal(event.featured, true);
  assert.equal(event.district, 'Vera');
  assert.equal(event.priceGel, 0);
});

test('unknown price stays null; unknown district and category are dropped', () => {
  const [{ event }] = sanityToEvents([doc({ district: 'Mars', categories: ['music', 'bogus'] })], NOW);
  assert.equal(event.priceGel, null);
  assert.equal(event.district, undefined);
  assert.deepEqual(event.categories, ['music']);
});

test('drops past events and skips untitled ones; keeps the next session of a multi-session event', () => {
  const out = sanityToEvents(
    [
      doc({ _id: 'past', start: '2026-12-01T10:00:00Z' }),
      doc({ _id: 'untitled', title: ' ' }),
      doc({ _id: 'multi', start: '2026-12-01T10:00:00Z', moreStarts: ['2026-12-20T10:00:00Z'] }),
    ],
    NOW,
  );
  assert.deepEqual(out.map((o) => o.event.id), ['sanity-multi']);
  assert.equal(out[0]!.event.start, '2026-12-20T14:00:00+04:00');
});

test('only https booking links are kept', () => {
  const ok = sanityToEvents([doc({ booking: { kind: 'tickets', url: 'https://x.ge/e' } })], NOW)[0]!.event;
  const bad = sanityToEvents([doc({ booking: { kind: 'tickets', url: 'javascript:alert(1)' } })], NOW)[0]!.event;
  assert.deepEqual(ok.booking, { kind: 'tickets', url: 'https://x.ge/e' });
  assert.equal(bad.booking, undefined);
});

test('a Sanity event replaces the crawled event with its source URL', () => {
  const crawled = (id: string, url: string, start: string): TbilisiEvent => ({
    id, title: id, categories: [], tags: [], venue: '', start, priceGel: null, description: '',
    booking: { kind: 'tickets', url },
  });
  const merged = mergeSanityEvents(
    [crawled('a', 'https://t.ge/a', '2026-12-11T20:00:00+04:00'), crawled('b', 'https://t.ge/b', '2026-12-13T20:00:00+04:00')],
    sanityToEvents([doc({ sourceUrl: 'https://t.ge/a' })], NOW),
  );
  assert.deepEqual(merged.map((e) => e.id), ['sanity-abc-123', 'b']);
});
