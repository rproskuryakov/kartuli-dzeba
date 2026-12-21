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

test('picks leave out all-day events, whose 05:00 start is not a time', () => {
  const picks = pickDigest(
    [
      ev({ title: 'Museum', start: '2026-12-11T05:00:00+04:00', allDay: true }),
      ev({ title: 'Concert', start: '2026-12-11T20:00:00+04:00' }),
    ],
    'today',
    new Date('2026-12-11T04:00:00+04:00'),
  );
  assert.deepEqual(picks.map((p) => p.event.title), ['Concert']);
});

test('today prefers the evening, with daytime events filling what is left', () => {
  const morning = new Date('2026-12-11T07:00:00+04:00');
  const day = Array.from({ length: 8 }, (_, i) =>
    ev({ title: `Day ${i}`, venue: `V${i}`, start: `2026-12-11T${String(8 + i).padStart(2, '0')}:00:00+04:00`, categories: [`c${i}`] }),
  );
  const picks = pickDigest([...day, ev({ title: 'Late jazz', start: '2026-12-11T23:00:00+04:00' })], 'today', morning);
  assert.equal(picks.length, 8);
  assert.ok(picks.some((p) => p.event.title === 'Late jazz'));
  assert.ok(!picks.some((p) => p.event.title === 'Day 7'));
});

test('today spreads its picks over the evening, one per starting hour before any second', () => {
  const early = Array.from({ length: 8 }, (_, i) =>
    ev({ title: `Early ${i}`, venue: `E${i}`, start: '2026-12-11T19:00:00+04:00', categories: [`e${i}`] }),
  );
  const late = ev({ title: 'Jazz at 22', venue: 'Club', start: '2026-12-11T22:00:00+04:00', categories: ['music'] });
  const titles = pickDigest([...early, late], 'today', friday).map((p) => p.event.title);
  assert.equal(titles.length, 8);
  assert.ok(titles.includes('Jazz at 22'));
});

test('venue names match across spellings of theatre', () => {
  const picks = pickDigest(
    [ev({ title: 'August', venue: 'Liberty Theatre' }), ev({ title: 'აგვისტო', venue: 'Liberty Theater' })],
    'today',
    friday,
  );
  assert.equal(picks.length, 1);
});

test('two listings at the same venue and start are one pick', () => {
  const picks = pickDigest(
    [ev({ title: 'I can see the Sun', venue: 'Youth Theatre' }), ev({ title: 'I see the sun', venue: 'Youth Theatre' })],
    'today',
    friday,
  );
  assert.equal(picks.length, 1);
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
  const films = ['F1', 'F2', 'F3'].map((title) => ev({ title, venue: title, categories: ['film'] }));
  const talks = ['T1', 'T2'].map((title) => ev({ title, venue: title, categories: ['talks'] }));
  const titles = pickDigest([...films, ...talks, ev({ title: 'M' })], 'today', friday).map((p) => p.event.title);
  assert.equal(titles.filter((t) => t.startsWith('F')).length, 1);
  assert.equal(titles.filter((t) => t.startsWith('T')).length, 1);
  assert.ok(titles.includes('M'));
});

test('a weekend list does not put everything on Friday', () => {
  const fri = Array.from({ length: 8 }, (_, i) => ev({ title: `Fri ${i}`, venue: `V${i}`, categories: [`c${i}`], start: '2026-12-11T20:00:00+04:00' }));
  const sat = [ev({ title: 'Sat', start: '2026-12-12T20:00:00+04:00', categories: ['art'] })];
  const titles = pickDigest([...fri, ...sat], 'weekend', thursday).map((p) => p.event.title);
  assert.equal(titles.filter((t) => t.startsWith('Fri')).length, 4);
  assert.ok(titles.includes('Sat'));
});

test('the message is Telegram HTML, escaped, with times in Tbilisi time and a link home', () => {
  const picks = pickDigest([ev({ title: 'Rock & <Roll>', priceGel: 0 })], 'today', friday);
  const text = formatDigest('today', picks, friday, 'https://www.kartulidzeba.app')!;
  assert.match(text, /^<b>Today in Tbilisi · Fri 11 Dec<\/b>/);
  assert.match(text, /21:00 · <a href="https:\/\/example.org\/events\/jazz\/\?utm_source=telegram">Rock &amp; &lt;Roll&gt;<\/a> — Nilo · free/);
  assert.match(text, /<a href="https:\/\/www.kartulidzeba.app\/\?utm_source=telegram">www.kartulidzeba.app<\/a>/);
});

test('nothing on gives no message, and a long one is cut to fit Telegram', () => {
  assert.equal(formatDigest('today', [], friday, 'https://x'), null);
  const many = Array.from({ length: 10 }, (_, i) => ev({ title: 'T'.repeat(400) + i, categories: [`c${i}`] }));
  const text = formatDigest('today', many.map((event) => ({ event, at: new Date(event.start) })), friday, 'https://x')!;
  assert.ok(text.length <= 4096);
});
