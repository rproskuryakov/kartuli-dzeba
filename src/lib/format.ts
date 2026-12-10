import type { TbilisiEvent } from '../data/events.ts';

const tz = 'Asia/Tbilisi';
const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, ...opts });

const weekday = fmt({ weekday: 'short' });
const day = fmt({ day: 'numeric' });
const month = fmt({ month: 'short' });
const time = fmt({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const short = fmt({ day: 'numeric', month: 'short' });

export function dateBlock(e: TbilisiEvent) {
  const start = new Date(e.start);
  return { weekday: weekday.format(start), day: day.format(start), month: month.format(start) };
}

/** "19:30", "10:00–17:00", or "Until 10 Jan" for events running over several days. */
export function timeLabel(e: TbilisiEvent): string {
  const start = new Date(e.start);
  if (!e.end) return time.format(start);
  const end = new Date(e.end);
  if (end.getTime() - start.getTime() > 24 * 3_600_000) return `Until ${short.format(end)}`;
  return `${time.format(start)}–${time.format(end)}`;
}

export function priceLabel(e: TbilisiEvent): string {
  if (e.soldOut) return 'Sold out';
  if (e.priceGel === null) return 'See site';
  return e.priceGel === 0 ? 'Free' : `₾${e.priceGel}`;
}

/** Just the start: "19:30", used in the card's date pill. */
export function startLabel(e: TbilisiEvent): string {
  return time.format(new Date(e.start));
}

/** "until 20:20" for an event that ends the same day, else empty (long runs are shown as "Until 10 Jan" elsewhere). */
export function endLabel(e: TbilisiEvent): string {
  if (!e.end) return '';
  const start = new Date(e.start);
  const end = new Date(e.end);
  if (end.getTime() - start.getTime() > 24 * 3_600_000) return `until ${short.format(end)}`;
  return `until ${time.format(end)}`;
}
