import { tbilisiParts } from './search.ts';

const label = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tbilisi', weekday: 'short', day: 'numeric', month: 'short' });
// A day runs until 05:00 the next morning, like the date filters in search.ts.
const NIGHT_TAIL = 5 * 3_600_000;
const DAY = 86_400_000;

/** The Tbilisi calendar day an event belongs to, as a number that sorts and compares. */
export function dayKey(start: Date): number {
  const p = tbilisiParts(new Date(start.getTime() - NIGHT_TAIL));
  return Date.UTC(p.y, p.m, p.d);
}

/** "Today", "Tomorrow", or "Sat 13 Dec". Events already running (before today) read "Today". */
export function dayHeading(start: Date, now: Date): string {
  const diff = Math.round((dayKey(start) - dayKey(new Date(now.getTime() + NIGHT_TAIL))) / DAY);
  if (diff <= 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  return label.format(new Date(start.getTime() - NIGHT_TAIL));
}
