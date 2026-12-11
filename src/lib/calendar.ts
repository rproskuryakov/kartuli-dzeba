/**
 * "Add to calendar" for an event: an iCalendar (.ics) file, which Apple Calendar, Outlook and
 * most other apps open, and a Google Calendar link. No library: both formats are small.
 */
import { BOOKING_LABELS, eventEnd, type TbilisiEvent } from '../data/events.ts';

const PRODID = '-//kartuli-dzeba//events mockup//EN';

/** 2026-12-08T19:30:00+04:00 → 20261208T153000Z */
function utcStamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** An all-day event as calendar dates: the first day, and the day after the last (the end is exclusive). */
function dayRange(e: TbilisiEvent): [string, string] {
  const compact = (iso: string) => iso.slice(0, 10).replace(/-/g, '');
  const lastDay = Date.parse(`${(e.end ?? e.start).slice(0, 10)}T00:00:00Z`);
  return [compact(e.start), compact(new Date(lastDay + 86_400_000).toISOString())];
}

function location(e: TbilisiEvent): string {
  return [e.venue, e.district, 'Tbilisi', 'Georgia'].filter(Boolean).join(', ');
}

/** The description, with the booking link on its own line when there is one. */
function details(e: TbilisiEvent): string {
  if (!e.booking) return e.description;
  const link = `${BOOKING_LABELS[e.booking.kind]}: ${e.booking.url}`;
  return e.description ? `${e.description}\n\n${link}` : link;
}

/** Escapes a TEXT value (RFC 5545 §3.3.11). */
function escapeText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

const encoder = new TextEncoder();

/**
 * Folds a content line at 75 octets (RFC 5545 §3.1). Counts UTF-8 bytes, so Georgian titles
 * (three bytes a letter) fold in the right place and no character is split.
 */
function fold(line: string): string {
  const parts: string[] = [];
  let current = '';
  let bytes = 0;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    const limit = parts.length === 0 ? 75 : 74; // continuation lines start with a space
    if (bytes + size > limit) {
      parts.push(current);
      current = '';
      bytes = 0;
    }
    current += ch;
    bytes += size;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

/**
 * @param stamp When the file was made (DTSTAMP). Passed in so builds are reproducible.
 */
export function toIcs(e: TbilisiEvent, stamp: Date): string {
  const summary = e.titleKa ? `${e.title} (${e.titleKa})` : e.title;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${PRODID}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${e.id}@kartuli-dzeba`,
    `DTSTAMP:${utcStamp(stamp)}`,
    ...(e.allDay
      ? [`DTSTART;VALUE=DATE:${dayRange(e)[0]}`, `DTEND;VALUE=DATE:${dayRange(e)[1]}`]
      : [`DTSTART:${utcStamp(new Date(e.start))}`, `DTEND:${utcStamp(eventEnd(e))}`]),
    `SUMMARY:${escapeText(summary)}`,
    `LOCATION:${escapeText(location(e))}`,
    `DESCRIPTION:${escapeText(details(e))}`,
    ...(e.booking ? [`URL:${e.booking.url}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}

export function googleCalendarUrl(e: TbilisiEvent): string {
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: e.title,
    dates: e.allDay ? dayRange(e).join('/') : `${utcStamp(new Date(e.start))}/${utcStamp(eventEnd(e))}`,
    ctz: 'Asia/Tbilisi',
    location: location(e),
    details: details(e),
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}
