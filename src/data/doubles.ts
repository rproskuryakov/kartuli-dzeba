/**
 * Which listings are one event. Sources word the same evening differently ("Grand Christmas Market
 * at the Biltmore Hotel", "Big Christmas Market…"), so an equal title is too much to ask. Two
 * listings are taken for one only when they share a session's start, the venue, and the words of the
 * title that say which event it is. Meant to miss some rather than merge two different events: a
 * wrong merge hides one of them. The rules were read off the live events of December 2026.
 * Pure functions.
 */
import { listingKey, repeatKey, type EventRow, type Listing } from './db-events.ts';
import type { TbilisiEvent } from './events.ts';

const HOUR = 3_600_000;
const set = (words: string) => new Set(words.split(' '));

/** Say nothing about which event or place it is. */
const FILLER = set(
  'a an the at in on of and for with by to x feat amp s t premiere tbilisi georgia georgian theatre theater bar club hall restaurant hotel street str st state national academic ' +
    'в во и на с со для თბილისი თბილისის თეატრი და',
);
/** Shared by many events of one season, so they don't tell two at one venue apart. */
const GENERIC = set(
  'new year years eve nye happy christmas xmas holiday festive party celebration celebrate night evening concert show live event edition special big grand december january 2026 2027 2028 ' +
    'новый год новогодний новогодняя рождество рождественский концерт вечер вечеринка большой ახალი წელი საახალწლო საშობაო კონცერტი საღამო',
);
/** One listing for them and one without are two sessions. */
const CHILDREN = set('children childrens child kids kid детский детская дети детей საბავშვო ბავშვებისთვის');

function words(text: string): string[] {
  const plain = text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/(\p{L})['’‘`]s?(?=[^\p{L}]|$)/gu, '$1');
  return [...new Set(plain.match(/[\p{L}\p{N}]+/gu) ?? [])].filter((w) => !FILLER.has(w));
}

/** One edit apart at most. */
function near(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1);
}

/** The same word, give or take a letter of spelling ("Sokhumi", "Sukhumi"); numbers must be equal. */
const alike = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 5 && !/\d/.test(a + b) && near(a, b));

/** The share of the shorter list's words that the other has too. */
function overlap(a: string[], b: string[]): number {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length === 0 ? 0 : short.filter((w) => long.some((v) => alike(w, v))).length / short.length;
}

function sameTitle(a: string, b: string, venue: string[], enough: number): boolean {
  // "Suspect at Sigma" is "Suspect": where it is has been compared already.
  const [x, y] = [a, b].map((t) => words(t).filter((w) => !venue.includes(w))) as [string[], string[]];
  if (x.some((w) => CHILDREN.has(w)) !== y.some((w) => CHILDREN.has(w))) return false;
  const [p, q] = [x, y].map((l) => l.filter((w) => !GENERIC.has(w))) as [string[], string[]];
  const [m, n] = [p, q].map((l) => l.filter((w) => /^\d+$/.test(w))) as [string[], string[]];
  // "Vol. 1" and "Vol. 2".
  if (m.length && n.length && !m.some((w) => n.includes(w))) return false;
  if (p.length && q.length) return overlap(p, q) >= enough;
  // "Christmas Eve" and "Christmas Eve at Nilo"; but not "New Year's Eve" and "New Year's Eve: ABBA Ring".
  return p.length === 0 && q.length === 0 && Math.min(x.length, y.length) >= 2 && overlap(x, y) === 1;
}

/** Whether two listings that share a session are one event. */
export function sameEvent(a: TbilisiEvent, b: TbilisiEvent, enough = 0.6): boolean {
  const [v, w] = [words(a.venue), words(b.venue)];
  if (overlap(v, w) < 1) return false;
  const venue = [...v, ...w];
  const titles = (e: TbilisiEvent) => [e.title, e.titleKa].filter((t): t is string => Boolean(t));
  return titles(a).some((t) => titles(b).some((u) => sameTitle(t, u, venue, enough)));
}

/**
 * Ids of pages that sell a venue's whole programme, one title per session (a jazz club's bands, a
 * children's club's workshops). Such a page is none of the events on it.
 */
export function programmes(rows: EventRow[], ids: ReadonlyMap<string, Listing>): Set<string> {
  const first = new Map<string, EventRow>();
  const out = new Set<string>();
  const titles = (r: EventRow) => [r.title_en, r.title_ka, r.title_ru].filter((t): t is string => Boolean(t));
  for (const r of rows) {
    const key = listingKey(r);
    const other = first.get(key);
    if (!other) first.set(key, r);
    else if (!titles(r).some((t) => titles(other).some((u) => t === u || sameTitle(t, u, [], 0.6)))) out.add(ids.get(key)!.id);
  }
  return out;
}

const length = (e: TbilisiEvent) => (e.end ? Date.parse(e.end) - Date.parse(e.start) : 0);
/** A listing with a date but no hour. */
export const isDateOnly = (e: TbilisiEvent) => Boolean(e.allDay) && length(e) < 24 * HOUR;
/** An exhibition, a fair of several days: never one with a listing of another kind. */
const isLong = (e: TbilisiEvent) => !isDateOnly(e) && (Boolean(e.allDay) || length(e) > 12 * HOUR);
/** The site's day, which starts at 05:00 Tbilisi time (01:00 UTC). */
const dayOf = (start: string) => Math.floor((Date.parse(start) - HOUR) / (24 * HOUR));

/**
 * Listing id → the group it belongs to, the same for all listings of one event: those `sameEvent`
 * finds, those with the same title and venue (its other dates), those already merged (`aliases`)
 * and the pairs in `links`; those in `alone` are compared with none. `events` is the whole history, so a group stays together when the
 * session its listings shared is over.
 */
export function groupListings(events: TbilisiEvent[], links: [string, string][] = [], alone: ReadonlySet<string> = new Set()): Map<string, string> {
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== undefined && parent.get(root) !== root) root = parent.get(root)!;
    parent.set(id, root);
    return root;
  };
  const join = (a: string, b: string) => parent.set(find(a), find(b));

  const repeats = new Map<string, string>();
  const byStart = new Map<number, TbilisiEvent[]>();
  const byDay = new Map<number, { timed: TbilisiEvent[]; dateOnly: TbilisiEvent[] }>();
  for (const e of events) {
    find(e.id);
    for (const a of e.aliases ?? []) join(a, e.id);
    if (alone.has(e.id)) continue;
    const key = repeatKey(e);
    if (key) {
      if (repeats.has(key)) join(e.id, repeats.get(key)!);
      else repeats.set(key, e.id);
    }
    if (isLong(e)) continue;
    for (const s of new Set([e.start, ...(e.moreStarts ?? [])])) {
      const day = byDay.get(dayOf(s)) ?? { timed: [], dateOnly: [] };
      byDay.set(dayOf(s), day);
      if (isDateOnly(e)) day.dateOnly.push(e);
      else {
        day.timed.push(e);
        byStart.set(Date.parse(s), [...(byStart.get(Date.parse(s)) ?? []), e]);
      }
    }
  }
  for (const [a, b] of links) join(a, b);
  const compare = (a: TbilisiEvent, b: TbilisiEvent, enough?: number) => {
    if (find(a.id) !== find(b.id) && sameEvent(a, b, enough)) join(a.id, b.id);
  };
  for (const list of byStart.values()) list.forEach((a, i) => list.slice(i + 1).forEach((b) => compare(a, b)));
  // Without an hour to go by, the titles have to agree more.
  for (const { timed, dateOnly } of byDay.values()) {
    dateOnly.forEach((a, i) => [...dateOnly.slice(i + 1), ...timed].forEach((b) => compare(a, b, 0.75)));
  }
  return new Map([...parent.keys()].map((id) => [id, find(id)]));
}
