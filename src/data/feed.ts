/**
 * Where the site's events come from. By default the fixtures in `events.ts`, against the mock
 * clock. With `EVENTS_SOURCE=postgres` they are the crawled events in Postgres, against the real
 * clock, read once at build time, with the events curated in Sanity merged over them. In that mode an unreachable database fails the build instead of
 * quietly publishing fixtures.
 *
 *   EVENTS_SOURCE=postgres DATABASE_URL=postgresql://... npm run build
 *
 * `DATABASE_URL` defaults to the local Docker database (`npm run db:up`).
 */
import { pickFeatured, foldRepeats, listingKey, listings, rowsToEvents, rowsToListings, type EventRow } from './db-events.ts';
import { groupListings, programmes } from './doubles.ts';
import { DAY, endedSince, KEEP_ENDED_DAYS, keepAddresses, latestFirst, type Seen } from './history.ts';
import { mergeSanityEvents, sanityId, sanityToEvents, SANITY_EVENTS_QUERY, type SanityEventDoc } from './sanity-events.ts';
import { EVENTS, MOCK_NOW, type TbilisiEvent } from './events.ts';

export const LOCAL_DATABASE_URL = 'postgresql://kartuli:kartuli@localhost:5433/kartuli_dzeba';

/** A session not seen by any crawl for this long is taken to be gone from the source. */
export const STALE_AFTER_DAYS = 3;

export interface Feed {
  events: TbilisiEvent[];
  /** Events over for at most `KEEP_ENDED_DAYS`, latest first: they keep a page but are listed nowhere. */
  ended: TbilisiEvent[];
  /** The clock the page and its searches run on: fixed for fixtures, build time for live data. */
  now: string;
  /** False for fixtures. Live pages follow the visitor's own clock. */
  live: boolean;
}

/**
 * Every session ever crawled, because a page's address depends on which listing came first (see
 * `listings` and `keepAddresses`). Those over since before $1 come without their descriptions.
 */
export const EVENTS_SQL = `
  SELECT id, source, source_id, url, first_url, title_en, title_ka, title_ru, categories, starts_at, ends_at, all_day,
         venue_en, venue_ka, venue_ru, district, price_min_gel, sold_out, image_url, organizer,
         first_seen_at, last_seen_at,
         CASE WHEN coalesce(ends_at, starts_at) > $1 THEN description_en END AS description_en,
         CASE WHEN coalesce(ends_at, starts_at) > $1 THEN description_ka END AS description_ka,
         CASE WHEN coalesce(ends_at, starts_at) > $1 THEN description_ru END AS description_ru
  FROM events
  WHERE status = 'scheduled'
  ORDER BY starts_at`;

export type RunQuery = (sql: string, params: unknown[]) => Promise<EventRow[]>;

async function pgQuery(url: string): Promise<RunQuery> {
  const { default: pg } = await import('pg');
  return async (sql, params) => {
    const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 10_000 });
    await client.connect();
    try {
      return (await client.query(sql, params)).rows as EventRow[];
    } finally {
      await client.end();
    }
  };
}

/** Reads the published `event` documents from Sanity. Failing to reach it fails the build. */
export type FetchSanityEvents = () => Promise<SanityEventDoc[]>;

async function sanityFetch(): Promise<SanityEventDoc[]> {
  const { sanity } = await import('./sanity.ts');
  return sanity.fetch<SanityEventDoc[]>(SANITY_EVENTS_QUERY);
}

export async function loadFeed(
  env: Record<string, string | undefined> = process.env,
  options: { query?: RunQuery; clock?: () => Date; sanityEvents?: FetchSanityEvents } = {},
): Promise<Feed> {
  const source = env.EVENTS_SOURCE ?? 'fixtures';
  if (source === 'fixtures') return { events: EVENTS, ended: [], now: MOCK_NOW, live: false };
  if (source !== 'postgres') throw new Error(`EVENTS_SOURCE must be "fixtures" or "postgres", not "${source}"`);

  const now = (options.clock ?? (() => new Date()))();
  const query = options.query ?? (await pgQuery(env.DATABASE_URL || LOCAL_DATABASE_URL));
  const since = new Date(now.getTime() - KEEP_ENDED_DAYS * DAY);
  const rows = await query(EVENTS_SQL, [since]);
  const ids = listings(rows);
  const fresh = rows.filter((r) => !r.last_seen_at || +new Date(r.last_seen_at) > now.getTime() - STALE_AFTER_DAYS * DAY);
  // Events checked in the Studio go over the crawled ones. Those placed in the carousel come first;
  // crawled events with pictures fill the remaining slots.
  const docs = await (options.sanityEvents ?? sanityFetch)();
  const curated = sanityToEvents(docs, now);
  const crawled = rowsToEvents(fresh, now, ids);
  // A page without them would replace a good one, so this is a failed build. Checked before the Studio
  // events go in: a few of those must not hide that the crawls stopped or the database is empty.
  if (crawled.length === 0) {
    throw new Error(
      `No crawled events that are upcoming and were seen in the last ${STALE_AFTER_DAYS} days: run the crawlers. Refusing to build`,
    );
  }
  // The rest of the history: listings that are over, or that their source has taken down.
  const liveIds = new Set([...crawled, ...curated.map((c) => c.event)].flatMap((e) => [e.id, ...(e.aliases ?? [])]));
  const ever = new Date(0);
  const everCrawled = rowsToListings(rows, ever, ids).map((l) => l.event);
  const everCurated = sanityToEvents(docs, ever);
  const past = mergeSanityEvents(
    rowsToEvents(rows.filter((r) => !liveIds.has(ids.get(listingKey(r))!.id)), ever, ids),
    everCurated.filter((c) => !liveIds.has(c.event.id)),
  );
  const byUrl = new Map(everCurated.flatMap((c) => (c.sourceUrl ? [[c.sourceUrl, c.event.id] as const] : [])));
  const groups = groupListings(
    [...everCrawled, ...everCurated.map((c) => c.event)],
    [
      ...everCrawled.flatMap((e): [string, string][] => (e.booking && byUrl.has(e.booking.url) ? [[e.id, byUrl.get(e.booking.url)!]] : [])),
      // One event at two sellers, already merged by title and start whatever they call the venue.
      ...[...crawled, ...past].flatMap((e) => (e.aliases ?? []).map((a): [string, string] => [a, e.id])),
    ],
    programmes(rows, ids),
  );
  const groupOf = (e: TbilisiEvent) => groups.get(e.id);
  const seen: Seen = new Map([...ids.values()].map((l) => [l.id, l]));
  for (const d of docs) seen.set(sanityId(d), { firstSeen: d._createdAt ? Date.parse(d._createdAt) : Infinity, lastSeen: Infinity });

  const live = keepAddresses(foldRepeats(mergeSanityEvents(crawled, curated), groupOf), past, seen, since, groups);
  const over = live.left.filter((e) => endedSince(e, since, now, seen));
  const overIds = new Set(over.map((e) => e.id));
  const ended = keepAddresses(foldRepeats(over, groupOf), live.left.filter((e) => !overIds.has(e.id)), seen, since, groups).events;
  const merged = live.events;
  const events = pickFeatured(merged, Math.max(0, 5 - merged.filter((e) => e.featured).length));
  return { events, ended: latestFirst(ended), now: now.toISOString(), live: true };
}
