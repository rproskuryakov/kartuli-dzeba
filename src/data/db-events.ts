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
  url: string;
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
    twin.event = { ...winner };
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
 * merged. Sorted by that start.
 */
export function rowsToEvents(rows: EventRow[], now: Date): TbilisiEvent[] {
  const groups = new Map<string, EventRow[]>();
  for (const row of rows) {
    const key = `${row.source}|${row.url}`;
    let group = groups.get(key);
    if (!group) groups.set(key, (group = []));
    group.push(row);
  }

  const taken = new Set<string>();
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
      id: slug(r.url, taken, r.id),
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
  return mergeSellers(events).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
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
