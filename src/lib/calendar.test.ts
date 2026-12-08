import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EVENTS, MOCK_NOW } from '../data/events.ts';
import { googleCalendarUrl, toIcs } from './calendar.ts';

const byId = (id: string) => EVENTS.find((e) => e.id === id)!;
const stamp = new Date(MOCK_NOW);

test('ics has UTC start and end, with a three-hour default length', () => {
  const ics = toIcs(byId('trio-mtkvari'), stamp);
  assert.match(ics, /\r\nDTSTART:20261208T170000Z\r\n/); // 21:00 in Tbilisi
  assert.match(ics, /\r\nDTEND:20261208T200000Z\r\n/);
  assert.match(ics, /\r\nUID:trio-mtkvari@kartuli-dzeba\r\n/);
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
});

test('ics escapes commas and keeps lines within 75 bytes without splitting Georgian letters', () => {
  const ics = toIcs(byId('saperavi-after-dark'), stamp);
  assert.match(ics, /LOCATION:Wine Factory N1\\, Vera\\, Tbilisi\\, Georgia/);
  for (const line of ics.split('\r\n')) {
    assert.ok(new TextEncoder().encode(line).length <= 75, `too long: ${line}`);
  }
  const unfolded = ics.replace(/\r\n /g, '');
  assert.match(unfolded, /SUMMARY:Saperavi After Dark: natural wine night \(საფერავი ღამით\)/);
});

test('google link carries the event times and place', () => {
  const url = new URL(googleCalendarUrl(byId('bassiani-friday')));
  assert.equal(url.searchParams.get('dates'), '20261211T195900Z/20261212T060000Z');
  assert.equal(url.searchParams.get('location'), 'Bassiani, Didube, Tbilisi, Georgia');
});

test('the booking link goes into the description and URL, and is absent for walk-in events', () => {
  const unfolded = toIcs(byId('swan-lake'), stamp).replace(/\r\n /g, '');
  assert.match(unfolded, /\r\nURL:https:\/\/example\.com\/tickets\/swan-lake\r\n/);
  assert.match(unfolded, /\\n\\nBuy tickets: https:\/\/example\.com\/tickets\/swan-lake/);
  assert.doesNotMatch(toIcs(byId('dry-bridge-flea'), stamp), /\r\nURL:/);
});
