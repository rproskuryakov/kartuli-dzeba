/**
 * Events that are over, and addresses that last. A page keeps its address for as long as anything
 * can link to it: an event that has ended stays up for `KEEP_ENDED_DAYS`, and an event listed on
 * several pages (one per date, or by two sellers) has the id of the listing seen first, whichever
 * of them comes next. Pure functions; `feed.ts` reads the data.
 */
import { repeatKey } from './db-events.ts';
import { DEFAULT_DURATION_MS, type TbilisiEvent } from './events.ts';

export const DAY = 24 * 3_600_000;
/** How long an event's page stays after its last session. */
export const KEEP_ENDED_DAYS = 90;
/** The most ended events that keep a page: Workers' free plan serves at most 20,000 files. */
export const MAX_ENDED = 8000;
/**
 * An event no crawl saw in the last days before it ended was probably withdrawn, so it is not said
 * to have taken place. Looser than `STALE_AFTER_DAYS`, because crawls are run by hand and can be days apart.
 */
const SEEN_BEFORE_END_DAYS = 7;

/** When each listing was first and last seen, by id. */
export type Seen = Map<string, { firstSeen: number; lastSeen: number }>;

/** When the event's last session is over. */
export function lastEnd(e: Pick<TbilisiEvent, 'start' | 'end' | 'moreStarts' | 'nextEnd'>): Date {
  const starts = [e.start, ...(e.moreStarts ?? [])].map((s) => Date.parse(s) + DEFAULT_DURATION_MS);
  return new Date(e.end ? Date.parse(e.end) : Math.max(...starts, e.nextEnd ? Date.parse(e.nextEnd) : 0));
}

const idsOf = (e: TbilisiEvent) => [e.id, ...(e.aliases ?? [])];

/** Took place, as far as we know, between `since` and `now`. */
export function endedSince(e: TbilisiEvent, since: Date, now: Date, seen: Seen): boolean {
  const end = lastEnd(e);
  const lastSeen = Math.max(...idsOf(e).map((id) => seen.get(id)?.lastSeen ?? Infinity));
  return end > since && end <= now && lastSeen > end.getTime() - SEEN_BEFORE_END_DAYS * DAY;
}

export const latestFirst = (events: TbilisiEvent[]) =>
  [...events].sort((a, b) => lastEnd(b).getTime() - lastEnd(a).getTime()).slice(0, MAX_ENDED);

/**
 * Gives each event the id of its first-seen listing, counting those in `others` (over, or gone from
 * their source) with the same title and venue, or the listing a Studio event replaced (`bySource`:
 * its address → the Studio event's id). The remaining ids become aliases, except of listings over
 * since before `since`. `left` is what belonged to none of the events.
 */
export function keepAddresses(
  events: TbilisiEvent[],
  others: TbilisiEvent[],
  seen: Seen,
  since: Date,
  bySource: ReadonlyMap<string, string> = new Map(),
): { events: TbilisiEvent[]; left: TbilisiEvent[] } {
  const byKey = new Map<string, TbilisiEvent>();
  const byId = new Map<string, TbilisiEvent>();
  for (const e of events) {
    const key = repeatKey(e);
    if (key) byKey.set(key, e);
    for (const id of idsOf(e)) byId.set(id, e);
  }
  const joined = new Map<TbilisiEvent, TbilisiEvent[]>();
  const left = others.filter((o) => {
    const e = byId.get(bySource.get(o.booking?.url ?? '') ?? '') ?? byKey.get(repeatKey(o) ?? '');
    if (e) joined.set(e, [...(joined.get(e) ?? []), o]);
    return !e;
  });
  const firstSeen = (id: string) => seen.get(id)?.firstSeen ?? Infinity;
  const settled = events.map((e) => {
    const more = joined.get(e) ?? [];
    const all = [...idsOf(e), ...more.flatMap(idsOf)];
    if (all.length === 1) return e;
    const id = all.reduce((a, b) => (firstSeen(b) < firstSeen(a) || (firstSeen(b) === firstSeen(a) && b < a) ? b : a));
    const recent = [...idsOf(e), ...more.filter((o) => lastEnd(o) > since).flatMap(idsOf)];
    return { ...e, id, aliases: recent.filter((a) => a !== id) };
  });
  return { events: settled, left };
}
