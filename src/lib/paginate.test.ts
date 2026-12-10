import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clampPage, pageCount, pageOf, pageRange, pageSizeFor, pageWindow } from './paginate.ts';

test('ten events to a page on phones, thirty on desktop', () => {
  assert.equal(pageSizeFor(true), 10);
  assert.equal(pageSizeFor(false), 30);
});

test('page counts', () => {
  assert.equal(pageCount(0, 10), 1);
  assert.equal(pageCount(10, 10), 1);
  assert.equal(pageCount(11, 10), 2);
  assert.equal(pageCount(443, 10), 45);
  assert.equal(pageCount(443, 30), 15);
  assert.equal(pageCount(30, 30), 1);
});

test('clamping a page from the URL', () => {
  assert.equal(clampPage(0, 5), 1);
  assert.equal(clampPage(9, 5), 5);
  assert.equal(clampPage(2.7, 5), 2);
  assert.equal(clampPage(NaN, 5), 1);
});

test('which page an item is on, and its range', () => {
  assert.equal(pageOf(0, 10), 1);
  assert.equal(pageOf(9, 10), 1);
  assert.equal(pageOf(10, 10), 2);
  assert.equal(pageOf(59, 30), 2);
  assert.deepEqual(pageRange(1, 25, 10), [0, 10]);
  assert.deepEqual(pageRange(3, 25, 10), [20, 25]);
  assert.deepEqual(pageRange(2, 45, 30), [30, 45]);
});

test('page buttons', () => {
  assert.deepEqual(pageWindow(1, 1), [1]);
  assert.deepEqual(pageWindow(2, 4), [1, 2, 3, 4]);
  assert.deepEqual(pageWindow(1, 45), [1, 2, null, 45]);
  assert.deepEqual(pageWindow(20, 45), [1, null, 19, 20, 21, null, 45]);
  assert.deepEqual(pageWindow(4, 45), [1, 2, 3, 4, 5, null, 45]);
  assert.deepEqual(pageWindow(45, 45), [1, null, 44, 45]);
});
