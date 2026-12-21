import assert from 'node:assert/strict';
import test from 'node:test';
import { pageKind } from './analytics.ts';

test('names the kind of page an address is', () => {
  const kinds = { '/': 'home', '/events/jazz-1/': 'event', '/category/music/': 'category', '/district/vake': 'district', '/submit': 'submit', '/404': 'other', '/constructor': 'other' };
  for (const [path, kind] of Object.entries(kinds)) assert.equal(pageKind(path), kind, path);
});
