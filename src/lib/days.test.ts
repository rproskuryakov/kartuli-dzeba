import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayHeading, dayKey } from './days.ts';

// Tbilisi is UTC+4.
const now = new Date('2026-12-10T12:00:00+04:00');

test('today, tomorrow and later days', () => {
  assert.equal(dayHeading(new Date('2026-12-10T19:00:00+04:00'), now), 'Today');
  assert.equal(dayHeading(new Date('2026-12-11T10:00:00+04:00'), now), 'Tomorrow');
  assert.equal(dayHeading(new Date('2026-12-13T20:00:00+04:00'), now), 'Sun 13 Dec');
});

test('a night-time start belongs to the evening before', () => {
  assert.equal(dayHeading(new Date('2026-12-11T02:00:00+04:00'), now), 'Today');
  assert.equal(dayKey(new Date('2026-12-11T02:00:00+04:00')), dayKey(new Date('2026-12-10T21:00:00+04:00')));
});

test('time bands', async () => {
  const { bandOf } = await import('./days.ts');
  assert.equal(bandOf(new Date('2026-12-10T10:00:00+04:00')), 'day');
  assert.equal(bandOf(new Date('2026-12-10T17:59:00+04:00')), 'day');
  assert.equal(bandOf(new Date('2026-12-10T18:00:00+04:00')), 'evening');
  assert.equal(bandOf(new Date('2026-12-10T22:00:00+04:00')), 'late');
  assert.equal(bandOf(new Date('2026-12-11T01:30:00+04:00')), 'late');
  assert.equal(bandOf(new Date('2026-12-11T05:00:00+04:00')), 'day');
});
