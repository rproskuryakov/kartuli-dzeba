import assert from 'node:assert/strict';
import test from 'node:test';
import { pageKind, visitSource } from './analytics.ts';

test('names the kind of page an address is', () => {
  const kinds = { '/': 'home', '/events/jazz-1/': 'event', '/category/music/': 'category', '/district/vake': 'district', '/submit': 'submit', '/404': 'other', '/constructor': 'other' };
  for (const [path, kind] of Object.entries(kinds)) assert.equal(pageKind(path), kind, path);
});

test('says where a visit came from, and keeps it through reloads and Back', () => {
  const us = 'https://site.test';
  assert.equal(visitSource('?utm_source=Telegram', 'https://web.telegram.org/', us, '', true), 'telegram');
  assert.equal(visitSource('', 'https://www.google.com/', us, '', true), 'google.com');
  assert.equal(visitSource('', '', us, '', true), 'direct');
  assert.equal(visitSource('', `${us}/`, us, '', true), 'site');
  assert.equal(visitSource('', `${us}/`, us, 'telegram', true), 'telegram');
  assert.equal(visitSource('', 'https://web.telegram.org/', us, 'telegram', false), 'telegram');
  assert.equal(visitSource('', 'https://www.google.com/', us, 'telegram', true), 'google.com');
  assert.equal(visitSource('', 'android-app://org.telegram.messenger/', us, '', true), 'org.telegram.messenger');
});
