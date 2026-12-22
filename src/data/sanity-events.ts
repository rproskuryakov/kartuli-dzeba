/**
 * Events people have written or corrected in the Sanity Studio (`studio-content/`), mapped to the
 * site's `TbilisiEvent`s and merged over the crawled ones. Plain TypeScript, no Sanity client, so
 * the tests can feed it documents directly.
 */
import { tbilisiIso } from './db-events.ts';
import { CATEGORIES, DISTRICTS, type BookingKind, type Category, type District, type TbilisiEvent } from './events.ts';

/** Published `event` documents; drafts are invisible without a token. */
export const SANITY_EVENTS_QUERY = `*[_type == "event" && defined(start)]{
  _id, _createdAt, title, titleKa, placement, sourceUrl, start, end, allDay, moreStarts, venue, district, categories, tags,
  priceGel, description, soldOut, booking, "image": image{ "url": asset->url, alt }
} | order(start asc)`;

export interface SanityEventDoc {
  _id: string;
  _createdAt?: string;
  title?: string | null;
  titleKa?: string | null;
  placement?: 'main' | 'featured' | null;
  sourceUrl?: string | null;
  start?: string | null;
  end?: string | null;
  allDay?: boolean | null;
  moreStarts?: string[] | null;
  venue?: string | null;
  district?: string | null;
  categories?: string[] | null;
  tags?: string[] | null;
  priceGel?: number | null;
  description?: string | null;
  soldOut?: boolean | null;
  booking?: { kind?: string | null; url?: string | null } | null;
  image?: { url?: string | null; alt?: string | null } | null;
}

const KINDS: readonly BookingKind[] = ['tickets', 'booking', 'registration'];
const HOUR = 3_600_000;

/** An all-day document keeps its dates only: 05:00 on the first day to 23:59 on the last (see `TbilisiEvent.allDay`). */
function allDayDates(d: SanityEventDoc): SanityEventDoc {
  const day = (iso: string) => tbilisiIso(iso).slice(0, 10);
  return { ...d, moreStarts: [], start: `${day(d.start!)}T05:00:00+04:00`, end: `${day(d.end || d.start!)}T23:59:00+04:00` };
}

export const sanityId = (d: Pick<SanityEventDoc, '_id'>) => `sanity-${d._id.replace(/[^A-Za-z0-9-]+/g, '-')}`;

/** One event per document; sessions that have ended are dropped, and so is an event with none left. */
export function sanityToEvents(docs: SanityEventDoc[], now: Date): { event: TbilisiEvent; sourceUrl?: string }[] {
  const out: { event: TbilisiEvent; sourceUrl?: string }[] = [];
  for (const doc of docs) {
    const d = doc.allDay && doc.start ? allDayDates(doc) : doc;
    if (!d.title?.trim() || !d.start) continue;
    const primaryEnd = d.end ? Date.parse(d.end) : Date.parse(d.start) + 3 * HOUR;
    const sessions = [{ start: d.start, end: primaryEnd }]
      .concat((d.moreStarts ?? []).map((s) => ({ start: s, end: Date.parse(s) + 3 * HOUR })))
      .filter((s) => Number.isFinite(s.end) && s.end > now.getTime())
      .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    const next = sessions[0];
    if (!next) continue;

    const event: TbilisiEvent = {
      id: sanityId(d),
      title: d.title.trim(),
      categories: (d.categories ?? []).filter((c): c is Category => c in CATEGORIES),
      tags: d.tags ?? [],
      venue: d.venue?.trim() ?? '',
      start: tbilisiIso(next.start),
      priceGel: typeof d.priceGel === 'number' ? d.priceGel : null,
      description: d.description?.trim() ?? '',
    };
    if (d.titleKa?.trim()) event.titleKa = d.titleKa.trim();
    if (d.district && (DISTRICTS as readonly string[]).includes(d.district)) event.district = d.district as District;
    // An end time belongs to a single session.
    if (sessions.length === 1 && d.end && next.start === d.start) event.end = tbilisiIso(d.end);
    if (sessions.length > 1) event.moreStarts = sessions.slice(1).map((s) => tbilisiIso(s.start));
    if (d.allDay) event.allDay = true;
    if (d.soldOut) event.soldOut = true;
    if (d.placement === 'featured') event.featured = true;
    if (d.image?.url) event.image = { url: `${d.image.url}?w=1200&auto=format`, alt: d.image.alt ?? '' };
    const kind = KINDS.find((k) => k === d.booking?.kind);
    if (kind && d.booking?.url?.startsWith('https://')) event.booking = { kind, url: d.booking.url };
    out.push({ event, sourceUrl: d.sourceUrl ?? undefined });
  }
  return out;
}

/**
 * Sanity events replace the crawled event whose ticket link is their `sourceUrl` (its id becomes an
 * alias, so its page stays), and join the rest.
 * Sorted by start.
 */
export function mergeSanityEvents(crawled: TbilisiEvent[], curated: { event: TbilisiEvent; sourceUrl?: string }[]): TbilisiEvent[] {
  const replacing = new Map<string, TbilisiEvent>();
  const added = curated.map((c) => {
    const event = { ...c.event };
    if (c.sourceUrl && !replacing.has(c.sourceUrl)) replacing.set(c.sourceUrl, event);
    return event;
  });
  const kept = crawled.filter((e) => {
    const by = e.booking && replacing.get(e.booking.url);
    if (by) by.aliases = [...(by.aliases ?? []), e.id, ...(e.aliases ?? [])];
    return !by;
  });
  return [...kept, ...added].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}
