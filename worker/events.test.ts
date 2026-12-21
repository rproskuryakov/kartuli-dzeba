import assert from 'node:assert/strict';
import test from 'node:test';
import { createEventsHandler, type DataPoint } from './events.ts';

const URL_ = 'https://site.test/api/events';
const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request(URL_, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });

function setup(allow?: () => Promise<boolean>) {
  const points: DataPoint[] = [];
  return { points, handle: createEventsHandler({ dataset: { writeDataPoint: (p) => points.push(p) }, allow }) };
}

test('writes known events in the fixed column order', async () => {
  const { points, handle } = setup();
  const res = await handle(
    post({
      session: 'abcdefgh-1234',
      lang: 'ka',
      source: 'telegram',
      visit: 2,
      viewport: 390,
      build: 1000,
      events: [
        { name: 'event_opened', at: 5, props: { event_id: 'e1', from: 'list', position: 3, results: 9, list_id: 'l1' } },
        { name: 'list_shown', at: 6, props: { shown: ['e1', 'e2', 7], filters: 'when=today' } },
        { name: 'booking_clicked', at: 8, props: { event_id: 'e1', kind: 'tickets', from: 'landing', domain: 'tkt.ge', page: 'category', section: 'card' } },
        { name: 'map_clicked', at: 9, props: { event_id: 'e1', from: 'page', domain: 'google.com' } },
        { name: 'event_impression', at: 10, props: { event_id: 'e3', from: 'featured', position: 2 } },
        { name: 'made_up', at: 7, props: {} },
      ],
    }),
  );
  assert.equal(res.status, 204);
  assert.equal(points.length, 5);
  assert.deepEqual(points[0]!.indexes, ['abcdefgh-1234']);
  assert.deepEqual(points[0]!.blobs.slice(0, 3), ['event_opened', 'e1', 'list']);
  assert.equal(points[0]!.blobs[13], 'l1');
  assert.deepEqual(points[0]!.doubles, [5, 3, 9, 0, 0, 390, 2, 1000]);
  assert.equal(points[1]!.blobs[6], 'e1,e2');
  assert.equal(points[1]!.blobs.length, 19);
  assert.deepEqual(points[2]!.blobs.slice(14), ['4', 'tkt.ge', 'category', 'card', 'telegram']);
  assert.deepEqual(points[3]!.blobs.slice(0, 3), ['map_clicked', 'e1', 'page']);
  assert.deepEqual(points[4]!.blobs.slice(0, 3), ['event_impression', 'e3', 'featured']);
  assert.equal(points[4]!.doubles[1], 2);
});

test('refuses other origins, bad bodies and callers over the limit', async () => {
  const { points, handle } = setup();
  const ok = { session: 'abcdefgh', events: [{ name: 'search', props: {} }] };
  assert.equal((await handle(post(ok, { origin: 'https://elsewhere.test' }))).status, 403);
  assert.equal((await handle(post('nonsense'))).status, 400);
  assert.equal((await handle(post({ ...ok, session: 'x' }))).status, 400);
  assert.equal((await handle(new Request(URL_))).status, 405);
  assert.equal(points.length, 0);
  assert.equal((await setup(async () => false).handle(post(ok))).status, 429);
});
