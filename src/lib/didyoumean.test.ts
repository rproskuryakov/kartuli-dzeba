import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EVENTS } from '../data/events.ts';
import { didYouMean } from './didyoumean.ts';

test('swaps a mistyped word for the nearest word in the events', () => {
  assert.equal(didYouMean(EVENTS, 'swam lake', ['swam', 'lake']), 'swan lake');
});

test('a swap of two neighbouring letters counts as one typo', () => {
  assert.equal(didYouMean(EVENTS, 'sawn lake', ['sawn', 'lake']), 'swan lake');
});

test('keeps the rest of the query and its other words', () => {
  assert.equal(didYouMean(EVENTS, 'free Swam tonight', ['swam']), 'free swan tonight');
});

test('nothing to offer for known words, words still being typed, or nonsense', () => {
  assert.equal(didYouMean(EVENTS, 'swan lake', ['swan', 'lake']), null);
  assert.equal(didYouMean(EVENTS, 'swa', ['swa']), null);
  assert.equal(didYouMean(EVENTS, 'qqqqqqq', ['qqqqqqq']), null);
});
