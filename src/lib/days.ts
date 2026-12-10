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

export type TimeBand = 'day' | 'evening' | 'late';

/** Start-hour windows of the time bands on the 0–29 scale (24–29 is after midnight). */
export const TIME_BANDS: Record<TimeBand, { hours: [number, number]; label: string; heading: string }> = {
  day: { hours: [5, 18], label: 'Daytime', heading: 'Morning and afternoon' },
  evening: { hours: [18, 22], label: 'Evening', heading: 'Evening · from 18:00' },
  late: { hours: [22, 29], label: 'Late', heading: 'Late · from 22:00' },
};

/** The part of the day an event starts in. Starts before 05:00 count as late, like the day itself. */
export function bandOf(start: Date): TimeBand {
  const h = tbilisiParts(start).hour;
  const scaled = h < 5 ? h + 24 : h;
  return scaled < 18 ? 'day' : scaled < 22 ? 'evening' : 'late';
}
