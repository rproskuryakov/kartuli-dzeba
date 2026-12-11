import assert from 'node:assert/strict';
import { test } from 'node:test';
import { digestWindow, formatDigest, pickDigest, type FeedEvent } from './digest.ts';

const thursday = new Date('2026-12-10T10:00:00+04:00');
const friday = new Date('2026-12-11T10:00:00+04:00');
const saturday = new Date('2026-12-12T23:00:00+04:00');

function ev(over: Partial<FeedEvent> = {}): FeedEvent {
  return {
    title: 'Jazz night', start: '2026-12-11T21:00:00+04:00', venue: 'Nilo', categories: ['music'], priceGel: 30,
    soldOut: false, url: 'https://example.org/events/jazz/', ...over,
  };
}

test('today runs from now until 05:00 the next morning', () => {
  const { from, to } = digestWindow('today', friday);
  assert.equal(from.toISOString(), friday.toISOString());
  assert.equal(to.toISOString(), new Date('2026-12-12T05:00:00+04:00').toISOString());
});

test('the weekend window is Friday 17:00 to Monday 05:00, whichever day of the week it is asked on', () => {
  const upcoming = digestWindow('weekend', thursday);
  assert.equal(upcoming.from.toISOString(), new Date('2026-12-11T17:00:00+04:00').toISOString());
  assert.equal(upcoming.to.toISOString(), new Date('2026-12-14T05:00:00+04:00').toISOString());
  const ongoing = digestWindow('weekend', saturday);
  assert.equal(ongoing.from.toISOString(), saturday.toISOString()); // already under way: from now
  assert.equal(ongoing.to.toISOString(), new Date('2026-12-14T05:00:00+04:00').toISOString());
});

test('picks skip sold-out and out-of-window events, and keep one session per title', () => {
  const picks = pickDigest(
    [
      ev({ title: 'A', soldOut: true }),
      ev({ title: 'B', start: '2026-12-20T20:00:00+04:00' }),
      ev({ title: 'C', start: '2026-12-10T20:00:00+04:00', otherStarts: ['2026-12-11T20:00:00+04:00'] }),
      ev({ title: 'c', start: '2026-12-11T22:00:00+04:00' }),
    ],
    'today',
    friday,
  );
  assert.deepEqual(picks.map((p) => p.event.title), ['C']);
  assert.equal(picks[0]!.at.toISOString(), new Date('2026-12-11T20:00:00+04:00').toISOString());
});

test('one film at most, and one talk', () => {
  const films = ['F1', 'F2', 'F3'].map((title) => ev({ title, categories: ['film'] }));
  const talks = ['T1', 'T2'].map((title) => ev({ title, categories: ['talks'] }));
  const titles = pickDigest([...films, ...talks, ev({ title: 'M' })], 'today', friday).map((p) => p.event.title);
  assert.equal(titles.filter((t) => t.startsWith('F')).length, 1);
  assert.equal(titles.filter((t) => t.startsWith('T')).length, 1);
  assert.ok(titles.includes('M'));
});

test('a weekend list does not put everything on Friday', () => {
  const fri = Array.from({ length: 8 }, (_, i) => ev({ title: `Fri ${i}`, categories: [`c${i}`], start: '2026-12-11T20:00:00+04:00' }));
  const sat = [ev({ title: 'Sat', start: '2026-12-12T20:00:00+04:00', categories: ['art'] })];
  const titles = pickDigest([...fri, ...sat], 'weekend', thursday).map((p) => p.event.title);
  assert.equal(titles.filter((t) => t.startsWith('Fri')).length, 4);
  assert.ok(titles.includes('Sat'));
});

test('the message is Telegram HTML, escaped, with times in Tbilisi time and a link home', () => {
  const picks = pickDigest([ev({ title: 'Rock & <Roll>', priceGel: 0 })], 'today', friday);
  const text = formatDigest('today', picks, friday, 'https://www.kartulidzeba.app')!;
  assert.match(text, /^<b>Today in Tbilisi · Fri 11 Dec<\/b>/);
  assert.match(text, /21:00 · <a href="https:\/\/example.org\/events\/jazz\/">Rock &amp; &lt;Roll&gt;<\/a> — Nilo · free/);
  assert.match(text, /<a href="https:\/\/www.kartulidzeba.app">www.kartulidzeba.app<\/a>/);
});

test('nothing on gives no message, and a long one is cut to fit Telegram', () => {
  assert.equal(formatDigest('today', [], friday, 'https://x'), null);
  const many = Array.from({ length: 10 }, (_, i) => ev({ title: 'T'.repeat(400) + i, categories: [`c${i}`] }));
  const text = formatDigest('today', many.map((event) => ({ event, at: new Date(event.start) })), friday, 'https://x')!;
  assert.ok(text.length <= 4096);
});
