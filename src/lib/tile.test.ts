import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CATEGORY_ICON, CATEGORY_TINT, iconFor, initialOf, tintFor } from './tile.ts';
import { CATEGORIES } from '../data/events.ts';

test('every category has a colour and an icon', () => {
  for (const c of Object.keys(CATEGORIES)) {
    assert.ok(CATEGORY_TINT[c] >= 1 && CATEGORY_TINT[c] <= 6, `${c} has no colour`);
    assert.ok(CATEGORY_ICON[c], `${c} has no icon`);
  }
});

test('the first category with a colour decides; without one, the id does, steadily', () => {
  assert.equal(tintFor(['unknown', 'theatre'], 'x'), CATEGORY_TINT.theatre);
  const a = tintFor([], 'some-event');
  assert.equal(a, tintFor([], 'some-event'));
  assert.ok(a >= 1 && a <= 6);
  assert.equal(iconFor(['unknown']), undefined);
  assert.equal(iconFor(['unknown', 'film']), CATEGORY_ICON.film);
});

test('the initial skips emoji and punctuation and works in three scripts', () => {
  assert.equal(initialOf('🎄 Christmas Market'), 'C');
  assert.equal(initialOf('“jazz” night'), 'J');
  assert.equal(initialOf('ქეთო და კოტე'), 'ქ');
  assert.equal(initialOf('Дед Мороз'), 'Д');
  assert.equal(initialOf('14+ show'), '1');
  assert.equal(initialOf('🎄🎄'), '');
});
