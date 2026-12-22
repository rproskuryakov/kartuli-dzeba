import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EVENTS, type TbilisiEvent } from '../data/events.ts';
import { decodeIndex, encodeIndex, EMBEDDING_DIMS } from './embed.ts';
import { atVenue, similarEvents, soonest, upcoming } from './similar.ts';

let day = 0;
/** Each on its own day, so none read as one listing for starting together. */
const event = (id: string, extra: Partial<TbilisiEvent> = {}): TbilisiEvent => ({
  ...EVENTS[0]!, start: new Date(Date.UTC(2027, 0, ++day, 15)).toISOString(), id, title: id, venue: id, soldOut: false, ...extra,
});

/** An index whose vectors point along two axes, so closeness is easy to read. */
function index(vectors: Record<string, [number, number]>) {
  const bytes = encodeIndex(
    Object.entries(vectors).map(([id, [x, y]]) => {
      const vector = new Int8Array(EMBEDDING_DIMS);
      vector[0] = x;
      vector[1] = y;
      return { id, vector };
    }),
  );
  return decodeIndex(bytes.buffer)!;
}

test('similar events come closest first, without the event itself', () => {
  const events = ['a', 'b', 'c'].map((id) => event(id));
  const out = similarEvents(index({ a: [127, 0], b: [0, 127], c: [127, 20] }), events);
  assert.deepEqual(out.get('a'), ['c', 'b']);
});

test('same title, sold out and a third event at one venue are left out', () => {
  const events = [
    event('a'),
    event('twin', { title: ' A ' }),
    event('gone', { soldOut: true }),
    event('v1', { venue: 'Hall' }),
    event('v2', { venue: 'hall' }),
    event('v3', { venue: 'Hall' }),
  ];
  const vectors = index({ a: [127, 0], twin: [127, 0], gone: [127, 1], v1: [127, 2], v2: [127, 3], v3: [127, 4] });
  assert.deepEqual(similarEvents(vectors, events).get('a'), ['v1', 'v2']);
});

test('one event worded two ways is listed once, and a title is never repeated', () => {
  const start = '2026-12-12T15:00:00Z';
  const events = [
    event('a', { start, title: 'Vintage Jazz Trio at Nilo: Live Concert', venue: 'Nilo Restaurant' }),
    event('b', { start, title: 'Vintage Jazz Trio at Nilo', venue: 'nilo.tbilisi' }),
    event('c', { title: 'A Christmas Dream', venue: 'Griboedov Theatre' }),
    event('d', { title: 'A Christmas Dream, Premiere', venue: 'A. Griboyedov Theatre' }),
    event('e', { title: 'A Christmas Dream for Children', venue: 'Youth Theatre', start: '2027-01-05T12:00:00Z' }),
  ];
  const vectors = index({ a: [127, 0], b: [127, 1], c: [127, 2], d: [127, 3], e: [127, 4] });
  assert.deepEqual(similarEvents(vectors, events).get('a'), ['c', 'e']);
});

test('the same start and nearly the same vector is one listing in two languages', () => {
  const start = '2026-12-12T15:00:00Z';
  const events = [
    event('dinner', { start }),
    event('ужин', { start }),
    event('later'),
    event('other', { start }),
  ];
  const vectors = index({ dinner: [127, 0], ужин: [127, 30], later: [127, 10], other: [0, 127] });
  assert.deepEqual(similarEvents(vectors, events).get('dinner'), ['later', 'other']);
});

test('an event without a vector has no list and is in none', () => {
  const out = similarEvents(index({ a: [127, 0], b: [127, 9] }), ['a', 'b', 'c'].map((id) => event(id)));
  assert.equal(out.has('c'), false);
  assert.deepEqual(out.get('a'), ['b']);
});

test('upcoming moves to the next session and drops finished events', () => {
  const e = event('a', { start: '2026-12-12T15:00:00Z', end: undefined, moreStarts: ['2026-12-14T15:00:00Z'] });
  assert.equal(upcoming(e, new Date('2026-12-12T16:00:00Z'))?.start, e.start);
  assert.equal(upcoming(e, new Date('2026-12-13T00:00:00Z'))?.start, '2026-12-14T15:00:00Z');
  assert.equal(upcoming(e, new Date('2026-12-15T00:00:00Z')), null);
});

test('at the same venue: soonest first, one per title, without sold out or already shown ones', () => {
  const here = (id: string, extra: Partial<TbilisiEvent> = {}) => event(id, { venue: 'Hall One', ...extra });
  const self = here('jazz night');
  const events = [
    self,
    here('opera', { start: '2027-03-02T15:00:00Z' }),
    here('ballet', { start: '2027-03-01T15:00:00Z' }),
    here('ballet again', { title: 'ballet', start: '2027-03-03T15:00:00Z' }),
    here('full', { soldOut: true }),
    here('shown'),
    event('elsewhere'),
  ];
  assert.deepEqual(atVenue(self, events, ['shown']).map((e) => e.id), ['ballet', 'opera']);
});

test('without vectors: the soonest of the same category, or of any, one per venue', () => {
  const over = event('over', { categories: ['art'] });
  const later = event('later', { categories: ['art'] });
  const others = [event('music', { categories: ['music'] }), event('gone', { categories: ['art'], soldOut: true }), event('b', { categories: ['art'], venue: 'Hall' }), event('c', { categories: ['art'], venue: 'Hall' })];
  const events = [later, ...others].sort((a, b) => b.id.localeCompare(a.id));
  assert.deepEqual(soonest(over, events).map((e) => e.id), ['later', 'b']);
  assert.deepEqual(soonest({ ...over, categories: [] }, events), []);
  assert.deepEqual(soonest(over, events, true).map((e) => e.id), ['later', 'music', 'b']);
});
