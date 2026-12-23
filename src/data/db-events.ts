/**
 * Turns rows of the Postgres `events` table (one row per session, written by `ingest/`) into the
 * site's `TbilisiEvent`s (one per event page, with its other sessions in `moreStarts`).
 *
 * Plain TypeScript, no database driver, so the tests can feed it rows directly.
 */
import { CATEGORIES, DISTRICTS, type Category, type District, type TbilisiEvent } from './events.ts';

/** The columns of `events` that the site reads (see db/init/001_schema.sql). */
export interface EventRow {
  id: number | string;
  source: string;
  source_id: string;
  /** Where the page is now; a crawl overwrites it. */
  url: string;
  /** Where it was when first stored, never changed: what the event's address is made of. */
  first_url?: string | null;
  title_en: string | null;
  title_ka: string | null;
  title_ru: string | null;
  categories: string[];
  starts_at: Date | string;
  ends_at: Date | string | null;
  all_day?: boolean;
  venue_en: string | null;
  venue_ka: string | null;
  venue_ru: string | null;
  district: string | null;
  /** Postgres returns numeric columns as strings. */
  price_min_gel: number | string | null;
  sold_out: boolean;
  image_url: string | null;
  organizer?: string | null;
  description_en?: string | null;
  description_ka?: string | null;
  description_ru?: string | null;
  /** When a crawl first and last saw this session. */
  first_seen_at?: Date | string;
  last_seen_at?: Date | string;
}

/**
 * Districts of venues we are sure about, until venue matching fills in the `district` column.
 * Keys are lower-case English venue names as the ticket sites write them.
 */
export const KNOWN_VENUE_DISTRICTS: Record<string, District> = {
  'tbilisi opera and ballet theatre': 'Mtatsminda',
  'marjanishvili theatre': 'Chugureti',
};

const TZ_OFFSET_MS = 4 * 3_600_000;

/** `2026-12-24T19:00:00+04:00`: Tbilisi time, the form the fixtures use. */
export function tbilisiIso(value: Date | string): string {
  const t = new Date(value);
  return new Date(t.getTime() + TZ_OFFSET_MS).toISOString().replace(/\.\d{3}Z$/, '+04:00');
}

/** One crawled listing: a source's page, whose sessions are the rows. */
export interface Listing {
  id: string;
  firstSeen: number;
  lastSeen: number;
}

const firstUrl = (r: Pick<EventRow, 'url' | 'first_url'>) => r.first_url || r.url;

/** By the page's first URL: a seller renames pages, and a language that fails to load changes the link. */
export const listingKey = (r: Pick<EventRow, 'source' | 'url' | 'first_url'>) => `${r.source}|${firstUrl(r)}`;

/**
 * Every listing's id, by `listingKey`. When two would get the same one, the listing stored first
 * keeps it and the other's ends in its first row's number, so ids stay the same from build to build
 * as long as `rows` holds the whole history, past sessions included.
 */
export function listings(rows: EventRow[]): Map<string, Listing> {
  const found = new Map<string, { url: string; row: number; firstSeen: number; lastSeen: number }>();
  for (const r of rows) {
    const seen = r.first_seen_at ? +new Date(r.first_seen_at) : 0;
    const last = r.last_seen_at ? +new Date(r.last_seen_at) : Infinity;
    const l = found.get(listingKey(r));
    if (!l) found.set(listingKey(r), { url: firstUrl(r), row: Number(r.id), firstSeen: seen, lastSeen: last });
    else {
      l.row = Math.min(l.row, Number(r.id));
      l.firstSeen = Math.min(l.firstSeen, seen);
      l.lastSeen = Math.max(l.lastSeen, last);
    }
  }
  const taken = new Set<string>();
  return new Map(
    [...found]
      .sort(([, a], [, b]) => a.row - b.row)
      .map(([key, l]) => [key, { id: slug(l.url, taken, l.row), firstSeen: l.firstSeen, lastSeen: l.lastSeen }]),
  );
}

function slug(url: string, taken: Set<string>, rowId: string | number): string {
  const u = new URL(url);
  const host = u.hostname.replace(/^www\./, '').split('.')[0]!;
  const path = u.pathname.split('/').filter(Boolean).join('-');
  let id = `${host}-${path}`.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || `event-${rowId}`;
  if (id.length > 80) id = id.slice(0, 80).replace(/-$/, '');
  if (taken.has(id)) id = `${id}-${rowId}`;
  taken.add(id);
  return id;
}

function first(...values: (string | null | undefined)[]): string {
  return values.find((v) => v && v.trim())?.trim() ?? '';
}

function isDistrict(x: string | null): x is District {
  return x !== null && (DISTRICTS as readonly string[]).includes(x);
}

/** Lower-case letters and digits only, so "Brazilian Night — at NILO!" and "brazilian night at nilo" match. */
function titleKey(title: string): string {
  return title.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** Which of two listings of the same event to keep: one with tickets left, then a price, then a picture. */
function better(a: TbilisiEvent, b: TbilisiEvent): TbilisiEvent {
  const rank = (e: TbilisiEvent) => [!e.soldOut, e.priceGel !== null, Boolean(e.image)].reduce((n, ok) => n * 2 + Number(ok), 0);
  return rank(b) > rank(a) ? b : a;
}

/**
 * The same event listed by two sellers (same start, same title in English or Georgian) becomes one
 * card, with the better listing's link and whatever the other one adds. Listings from the same
 * seller are never merged: two showtimes of one title are two sessions, not duplicates.
 */
function mergeSellers(events: { event: TbilisiEvent; source: string }[]): TbilisiEvent[] {
  const byKey = new Map<string, { event: TbilisiEvent; source: string }>();
  const out: { event: TbilisiEvent; source: string }[] = [];
  for (const item of events) {
    const keys = [item.event.title, item.event.titleKa]
      .filter((t): t is string => Boolean(t))
      .map((t) => `${item.event.start}|${titleKey(t)}`);
    const twin = keys.map((k) => byKey.get(k)).find((t) => t && t.source !== item.source);
    if (!twin) {
      for (const k of keys) byKey.set(k, item);
      out.push(item);
      continue;
    }
    const winner = better(twin.event, item.event);
    const loser = winner === twin.event ? item.event : twin.event;
    twin.event = { ...winner, aliases: [...(winner.aliases ?? []), loser.id, ...(loser.aliases ?? [])] };
    if (!twin.event.titleKa && loser.titleKa) twin.event.titleKa = loser.titleKa;
    if (twin.event.priceGel === null) twin.event.priceGel = loser.priceGel;
    if (!twin.event.description && loser.description) twin.event.description = loser.description;
    if (!twin.event.image && loser.image) twin.event.image = loser.image;
    if (!twin.event.organizer && loser.organizer) twin.event.organizer = loser.organizer;
    if (!twin.event.district && loser.district) twin.event.district = loser.district;
  }
  return out.map((i) => i.event);
}

/**
 * One event per page URL. `start` is the next session at or after `now`; sessions that have
 * ended are dropped, and so is an event with none left. Listings of one event by two sellers are
 * merged. Sorted by that start. `ids` are the listings' ids, from all the rows there are.
 */
export function rowsToEvents(rows: EventRow[], now: Date, ids = listings(rows)): TbilisiEvent[] {
  return mergeSellers(rowsToListings(rows, now, ids)).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}

/** The same before listings by two sellers are merged. */
export function rowsToListings(rows: EventRow[], now: Date, ids = listings(rows)): { event: TbilisiEvent; source: string }[] {
  const groups = new Map<string, EventRow[]>();
  for (const row of rows) {
    const key = listingKey(row);
    let group = groups.get(key);
    if (!group) groups.set(key, (group = []));
    group.push(row);
  }

  const events: { event: TbilisiEvent; source: string }[] = [];
  for (const group of groups.values()) {
    const sessions = group
      .map((r) => ({ row: r, start: new Date(r.starts_at), end: r.ends_at ? new Date(r.ends_at) : null }))
      .filter((s) => (s.end ?? new Date(s.start.getTime() + 3 * 3_600_000)) > now)
      .sort((a, b) => a.start.getTime() - b.start.getTime());
    const next = sessions[0];
    if (!next) continue;

    const r = next.row;
    const title = first(r.title_en, r.title_ka, r.title_ru);
    if (!title) continue;
    const venue = first(r.venue_en, r.venue_ka, r.venue_ru);
    const prices = sessions
      .map((s) => (s.row.price_min_gel === null ? null : Number(s.row.price_min_gel)))
      .filter((p): p is number => p !== null && Number.isFinite(p));
    const district = isDistrict(r.district) ? r.district : KNOWN_VENUE_DISTRICTS[venue.toLowerCase()];

    const event: TbilisiEvent = {
      id: ids.get(listingKey(r))!.id,
      title,
      categories: r.categories.filter((c): c is Category => c in CATEGORIES),
      tags: [],
      venue,
      start: tbilisiIso(next.start),
      priceGel: prices.length ? Math.min(...prices) : null,
      description: first(r.description_en, r.description_ka, r.description_ru),
      booking: { kind: 'tickets', url: r.url },
    };
    const ka = first(r.title_ka);
    if (ka && ka !== title) event.titleKa = ka;
    if (district) event.district = district;
    // An end time belongs to a single session; across several it would be one run-on event.
    if (sessions.length === 1 && next.end && next.end > next.start) event.end = tbilisiIso(next.end);
    if (sessions.length > 1 && next.end && next.end > next.start) event.nextEnd = tbilisiIso(next.end);
    if (r.all_day) event.allDay = true;
    if (sessions.length > 1) event.moreStarts = sessions.slice(1).map((s) => tbilisiIso(s.start));
    if (sessions.every((s) => s.row.sold_out)) event.soldOut = true;
    if (r.organizer) event.organizer = r.organizer;
    if (r.image_url) event.image = { url: r.image_url, alt: '' };
    events.push({ event, source: r.source });
  }
  return events;
}

/** A run of several days, or dates without hours: not a session that can be listed with others. */
export const isRun = (e: TbilisiEvent) => Boolean(e.allDay) || (Boolean(e.end) && Date.parse(e.end!) - Date.parse(e.start) > 12 * 3_600_000);

/** A curated event's words first, then ones in Latin letters, which more visitors read. */
const wording = (e: TbilisiEvent) => (e.id.startsWith('sanity-') ? 2 : 0) + (/\p{Script=Latin}/u.test(e.title) ? 1 : 0);

/** The listings of one event, soonest first, as a single event with all their dates. */
function fold(all: TbilisiEvent[]): TbilisiEvent {
  // A listing with only a date adds none to those that give the hour.
  const timed = all.filter((e) => !e.allDay);
  const group = timed.length > 0 ? timed : all;
  const first = group[0]!;
  const rest = all.filter((e) => e !== first);
  const lead = all.reduce((x, e) => (wording(e) > wording(x) ? e : x), first);
  const links = new Map<string, string>();
  // A listing with tickets left gives a date its link first.
  for (const e of [...group].sort((a, b) => Number(a.soldOut ?? false) - Number(b.soldOut ?? false))) {
    for (const s of [e.start, ...(e.moreStarts ?? [])]) if (e.booking && !links.has(s)) links.set(s, e.booking.url);
  }
  const starts = [...new Set(group.flatMap((e) => [e.start, ...(e.moreStarts ?? [])]))].sort((a, b) => Date.parse(a) - Date.parse(b));
  const { title, description, venue } = lead;
  const out: TbilisiEvent = { ...first, title, description, venue: venue || first.venue, start: starts[0]!, aliases: [...(first.aliases ?? []), ...rest.flatMap((e) => [e.id, ...(e.aliases ?? [])])] };
  if (starts.length > 1) {
    out.moreStarts = starts.slice(1);
    // As in `rowsToEvents`: an end belongs to one session.
    const end = first.nextEnd ?? first.end;
    delete out.end;
    if (end) out.nextEnd = end;
  }
  for (const e of rest) {
    out.titleKa ??= e.titleKa;
    out.district ??= e.district;
    out.image ??= e.image;
    out.organizer ??= e.organizer;
    out.booking ??= e.booking;
    if (!out.description) out.description = e.description;
    if (out.categories.length === 0) out.categories = e.categories;
    if (e.featured) out.featured = true;
  }
  if (lead.titleKa) out.titleKa = lead.titleKa;
  if (out.titleKa === out.title) delete out.titleKa;
  const prices = all.flatMap((e) => e.priceGel ?? []);
  out.priceGel = prices.length ? Math.min(...prices) : null;
  if (!all.every((e) => e.soldOut)) delete out.soldOut;
  const own = [...links].filter(([, url]) => url !== out.booking?.url);
  if (own.length) out.sessionUrls = Object.fromEntries(own);
  return out;
}

/** What the listings of one repeating event share: title and venue. Runs of days have none. */
export function repeatKey(e: TbilisiEvent): string | undefined {
  const title = titleKey(e.title);
  const venue = titleKey(e.venue);
  return title && venue && !isRun(e) ? `${title}|${venue}` : undefined;
}

/**
 * One event per title and venue, or per whatever `keyOf` says its listings share. Sources with a page for each date (and a second seller of the same
 * run) otherwise fill the list with one workshop many times over. Runs of days stay as they are.
 * The events must be sorted by start; each group takes the place of its soonest, and its id until
 * `keepAddresses` (history.ts) settles which listing's id the event has.
 */
export function foldRepeats(events: TbilisiEvent[], keyOf: (e: TbilisiEvent) => string | undefined = repeatKey): TbilisiEvent[] {
  const groups = new Map<string, TbilisiEvent[]>();
  for (const e of events) {
    const key = keyOf(e);
    if (key) groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  return events.flatMap((e) => {
    const group = groups.get(keyOf(e) ?? '');
    if (!group || group.length === 1) return [e];
    return group[0] === e ? [fold(group)] : [];
  });
}

/**
 * Marks up to `count` events to feature: the soonest that have a picture and are not sold out,
 * one per title (the same show can be listed by two ticket sites).
 */
export function pickFeatured(events: TbilisiEvent[], count = 6): TbilisiEvent[] {
  const seen = new Set<string>();
  let n = 0;
  return events.map((e) => {
    const title = e.title.toLowerCase();
    if (n < count && e.image && !e.soldOut && !seen.has(title)) {
      seen.add(title);
      n++;
      return { ...e, featured: true };
    }
    return e;
  });
}
