/**
 * "Similar events": each event's nearest neighbours by the cosine similarity of the embeddings the
 * build already makes for search (`embed.ts`). By content only, worked out once at build time.
 */
import type { TbilisiEvent } from '../data/events.ts';
import { similarities, type VectorIndex } from './embed.ts';

/** How many are shown. */
export const SHOWN = 4;
/** How many are kept, so there are still enough once some have passed since the build. */
export const KEPT = 8;
const PER_VENUE = 2;
const SESSION = 3 * 3_600_000;
/**
 * Two events that start together and are this close are one listed twice, maybe in another language.
 * Read off the live events: above it such pairs are duplicates, below it different New Year parties.
 */
const SAME_AT_ONCE = 0.87;

const key = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').trim();

/** Words that say nothing about which event or place it is. */
const FILLER = new Set(['a', 'an', 'the', 'at', 'in', 'of', 'and', 'for', 'with', 'tbilisi', 'theatre', 'theater', 'bar', 'club', 'hall', 'restaurant', 'street', 'str', 'st', 'premiere']);
const words = (text: string) => new Set((key(text).match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !FILLER.has(w)));
const shared = (a: Set<string>, b: Set<string>) => [...a].filter((w) => b.has(w)).length;

/**
 * Probably one event listed twice (two sources word it differently): the same title words, or most of
 * the shorter title in the other with the same start or venue, or the same start and nearly the same
 * vector.
 */
function sameListing(a: TbilisiEvent, b: TbilisiEvent, closeness: number): boolean {
  const together = Math.abs(Date.parse(a.start) - Date.parse(b.start)) <= 3_600_000;
  if (together && closeness >= SAME_AT_ONCE) return true;
  const x = words(a.title);
  const y = words(b.title);
  const size = Math.min(x.size, y.size);
  if (size === 0) return key(a.title) === key(b.title);
  if (shared(x, y) === x.size && x.size === y.size) return true;
  if (shared(x, y) / size < 0.7) return false;
  return together || shared(words(a.venue), words(b.venue)) > 0;
}

/**
 * Other events at the same venue, soonest first: one per title, without sold-out ones, the event
 * itself (under either listing's wording) or those in `shown`, which the page already links to.
 */
export function atVenue(event: TbilisiEvent, events: TbilisiEvent[], shown: string[] = [], limit = SHOWN): TbilisiEvent[] {
  const venue = key(event.venue);
  if (!venue) return [];
  const skip = new Set(shown);
  const titles = new Set([key(event.title)]);
  const out: TbilisiEvent[] = [];
  for (const other of events.filter((e) => key(e.venue) === venue).sort((a, b) => a.start.localeCompare(b.start))) {
    if (out.length === limit) break;
    if (other.id === event.id || other.soldOut || skip.has(other.id) || titles.has(key(other.title)) || sameListing(event, other, 0)) continue;
    titles.add(key(other.title));
    out.push(other);
  }
  return out;
}

function cosine(a: Int8Array, b: Int8Array): number {
  let dot = 0;
  let x = 0;
  let y = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    x += a[i]! * a[i]!;
    y += b[i]! * b[i]!;
  }
  return dot / (Math.sqrt(x * y) || 1);
}

/**
 * Event id → ids of the closest other events, closest first. Sold-out events and second listings of
 * the event itself or of one already picked are left out, and one venue gets at most two places.
 * Events without a vector get no list and appear in none. With `of`, the lists are for those other
 * events (ones that are over) instead of the ones listed.
 */
export function similarEvents(
  index: VectorIndex,
  events: TbilisiEvent[],
  limit = KEPT,
  of: { index: VectorIndex; events: TbilisiEvent[] } = { index, events },
): Map<string, string[]> {
  const byId = new Map(events.map((e) => [e.id, e]));
  const out = new Map<string, string[]>();
  const vectorOf = (i: VectorIndex, row: number) => i.data.subarray(row * i.dims, (row + 1) * i.dims);
  const vectors = new Map([of.index, index].flatMap((i) => i.ids.map((id, row) => [id, vectorOf(i, row)] as const)));
  const closeness = (a: string, b: string) => cosine(vectors.get(a)!, vectors.get(b)!);
  const sources = new Map(of.events.map((e) => [e.id, e]));
  of.index.ids.forEach((id) => {
    const event = sources.get(id);
    if (!event) return;
    const taken = [event];
    const venues = new Map<string, number>();
    const picks: string[] = [];
    for (const near of similarities(index, vectors.get(id)!).sort((a, b) => b.score - a.score)) {
      if (picks.length === limit) break;
      const other = byId.get(near.id);
      if (!other || other.id === id || other.soldOut || taken.some((t) => sameListing(t, other, closeness(t.id, other.id)))) continue;
      const venue = key(other.venue);
      if ((venues.get(venue) ?? 0) >= PER_VENUE) continue;
      taken.push(other);
      venues.set(venue, (venues.get(venue) ?? 0) + 1);
      picks.push(other.id);
    }
    if (picks.length > 0) out.set(id, picks);
  });
  return out;
}

/** The soonest events, one per venue, that share a category or (`any`) don't: what a page shows when there are no vectors. */
export function soonest(event: TbilisiEvent, events: TbilisiEvent[], any = false, limit = SHOWN): TbilisiEvent[] {
  const venues = new Set<string>();
  const out: TbilisiEvent[] = [];
  for (const other of [...events].sort((a, b) => a.start.localeCompare(b.start))) {
    if (out.length === limit) break;
    if (other.soldOut || venues.has(key(other.venue)) || !(any || other.categories.some((c) => event.categories.includes(c))) || sameListing(event, other, 0)) continue;
    venues.add(key(other.venue));
    out.push(other);
  }
  return out;
}

/** The event at its first session that isn't over by `now`, or null if all are. */
export function upcoming(event: TbilisiEvent, now: Date): TbilisiEvent | null {
  const t = now.getTime();
  if (event.end && Date.parse(event.end) > t) return event;
  const start = [event.start, ...(event.moreStarts ?? [])].find((s) => Date.parse(s) + SESSION > t);
  if (!start) return null;
  return start === event.start ? event : { ...event, start, end: undefined };
}
