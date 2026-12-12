import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TbilisiEvent } from '../data/events.ts';
import { forget, pickForYou, readHistory, remember } from './foryou.ts';

const now = new Date('2026-12-10T12:00:00+04:00');
const event = (id: string, extra: Partial<TbilisiEvent> = {}) =>
  ({ id, title: id, venue: `${id} hall`, start: '2026-12-12T19:00:00+04:00', ...extra }) as TbilisiEvent;
const map = (...events: TbilisiEvent[]) => new Map(events.map((e) => [e.id, e]));
const ids = (events: TbilisiEvent[]) => events.map((e) => e.id);
const none = () => undefined;

function memory() {
  const data = new Map<string, string>();
  const store = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
  return () => store;
}

test('events near a recent one, or near several, come first', () => {
  const byId = map(event('a'), event('b'), event('c'), event('old'));
  const history = [{ id: 'new', near: ['a'] }, { id: 'mid', near: ['b'] }, { id: 'old', near: ['c', 'b'] }];
  assert.deepEqual(ids(pickForYou(history, byId, none, now)), ['b', 'a', 'c']);
});

test('the current neighbours win over the stored ones', () => {
  const history = [{ id: 'x', near: ['a'] }];
  assert.deepEqual(ids(pickForYou(history, map(event('a'), event('b')), () => ['b'], now)), ['b']);
});

test('leaves out the opened, the over, the sold out, repeats of a title and a third at one venue', () => {
  const byId = map(
    event('opened', { title: 'Jazz night' }),
    event('again', { title: 'jazz night' }),
    event('over', { start: '2026-12-01T19:00:00+04:00' }),
    event('gone', { soldOut: true }),
    event('v1', { venue: 'Club' }),
    event('v2', { venue: 'Club' }),
    event('v3', { venue: 'club' }),
  );
  const history = [{ id: 'opened', near: ['again', 'over', 'gone', 'missing', 'v1', 'v2', 'v3'] }];
  assert.deepEqual(ids(pickForYou(history, byId, none, now)), ['v1', 'v2']);
});

test('a past session gives way to the next one', () => {
  const show = event('show', { start: '2026-12-01T19:00:00+04:00', moreStarts: ['2026-12-20T19:00:00+04:00'] });
  const [pick] = pickForYou([{ id: 'x', near: ['show'] }], map(show), none, now);
  assert.equal(pick!.start, '2026-12-20T19:00:00+04:00');
});

test('history: newest first, no repeats, capped, and cleared', () => {
  const store = memory();
  for (let i = 0; i < 25; i++) remember(`e${i}`, ['n'], store);
  remember('e10', ['m'], store);
  const history = readHistory(store);
  assert.equal(history.length, 20);
  assert.deepEqual(history[0], { id: 'e10', near: ['m'] });
  assert.equal(history.filter((o) => o.id === 'e10').length, 1);
  forget(store);
  assert.deepEqual(readHistory(store), []);
});

test('a damaged or blocked store is an empty history', () => {
  const bad = memory();
  bad().setItem('kartuli-dzeba:opened', '{oops');
  assert.deepEqual(readHistory(bad), []);
  const blocked = () => {
    throw new Error('blocked');
  };
  assert.deepEqual(readHistory(blocked), []);
  remember('a', [], blocked);
});
