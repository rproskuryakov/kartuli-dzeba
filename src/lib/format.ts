import type { TbilisiEvent } from '../data/events.ts';
import { dtf, t } from './i18n.ts';

// Formatters follow the current interface language (see i18n.ts); on the server that is English.
const weekday = () => dtf({ weekday: 'short' });
const day = () => dtf({ day: 'numeric' });
const month = () => dtf({ month: 'short' });
const time = () => dtf({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const short = () => dtf({ day: 'numeric', month: 'short' });

export function dateBlock(e: Pick<TbilisiEvent, 'start'>) {
  const start = new Date(e.start);
  return { weekday: weekday().format(start), day: day().format(start), month: month().format(start) };
}

/** "12 Dec · until 20:20 · Venue, District": the line under a card's title. */
export function cardMeta(e: Pick<TbilisiEvent, 'start' | 'end' | 'allDay'>, place: string): string {
  const d = dateBlock(e);
  return [`${d.day} ${d.month}`, endLabel(e), place].filter(Boolean).join(' · ');
}

/** "Fri 12 Dec": the start day, for screen readers ahead of the time. */
export function dayLabel(iso: string): string {
  const d = dateBlock({ start: iso });
  return `${d.weekday} ${d.day} ${d.month}`;
}

/** "19:30", "10:00–17:00", or "Until 10 Jan" for events running over several days. */
export function timeLabel(e: TbilisiEvent): string {
  const start = new Date(e.start);
  if (e.allDay) return e.end && endsLater(e) ? t('time.until', { date: short().format(new Date(e.end)) }) : t('time.allDay');
  if (!e.end) return time().format(start);
  const end = new Date(e.end);
  if (end.getTime() - start.getTime() > 24 * 3_600_000) return t('time.until', { date: short().format(end) });
  return `${time().format(start)}–${time().format(end)}`;
}

/** The dictionary key of a price shown as words ("Free", "Sold out", "See site"); none for an amount. */
export function priceKey(e: TbilisiEvent): 'price.soldOut' | 'price.seeSite' | 'price.free' | null {
  if (e.soldOut) return 'price.soldOut';
  if (e.priceGel === null) return 'price.seeSite';
  return e.priceGel === 0 ? 'price.free' : null;
}

export function priceLabel(e: TbilisiEvent): string {
  const key = priceKey(e);
  return key ? t(key) : `₾${e.priceGel}`;
}

/** Just the start: "19:30", used in the card's date pill. */
export function startLabel(e: Pick<TbilisiEvent, 'start' | 'allDay'>): string {
  if (e.allDay) return t('time.allDay');
  return time().format(new Date(e.start));
}

/** "until 20:20" for an event that ends the same day, else empty (long runs are shown as "Until 10 Jan" elsewhere). */
export function endLabel(e: Pick<TbilisiEvent, 'start' | 'end' | 'allDay'>): string {
  if (!e.end) return '';
  if (e.allDay) return endsLater(e) ? t('time.untilLower', { date: short().format(new Date(e.end)) }) : '';
  const start = new Date(e.start);
  const end = new Date(e.end);
  if (end.getTime() - start.getTime() > 24 * 3_600_000) return t('time.untilLower', { date: short().format(end) });
  return t('time.untilLower', { date: time().format(end) });
}

/** Does an all-day event run past its first day? (`end` is 23:59 of the last day.) */
function endsLater(e: Pick<TbilisiEvent, 'start' | 'end'>): boolean {
  return Date.parse(e.end!) - Date.parse(e.start) > 24 * 3_600_000 - 5 * 3_600_000;
}

/** Sites that sell the ticket themselves; a link anywhere else is just the event's page. */
const SELLERS = ['biletebi.ge', 'tkt.ge', 'cavea.ge', 'fomocinema.ge'];

/** What the booking button says, as a dictionary entry: it has to match what the link does. */
export function bookingLabel(
  booking: { kind: 'tickets' | 'booking' | 'registration'; url: string },
  priceGel: number | null,
): { key: 'book.on' | 'book.site' | 'book.tickets' | 'book.booking' | 'book.registration'; site?: string } {
  if (booking.kind !== 'tickets') return { key: `book.${booking.kind}` };
  let host = '';
  try {
    host = new URL(booking.url).hostname.replace(/^www\./, '');
  } catch {
    // Not an address: the general label stands.
    return { key: 'book.tickets' };
  }
  // The fixtures' invented links.
  if (host === 'example.com') return { key: 'book.tickets' };
  const site = SELLERS.find((s) => host === s || host.endsWith(`.${s}`));
  return site && priceGel !== 0 ? { key: 'book.on', site } : { key: 'book.site' };
}
