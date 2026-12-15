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
import { foldRepeats, pickFeatured, rowsToEvents, type EventRow } from './db-events.ts';
import { mergeSanityEvents, sanityToEvents, SANITY_EVENTS_QUERY, type SanityEventDoc } from './sanity-events.ts';
import { EVENTS, MOCK_NOW, type TbilisiEvent } from './events.ts';

export const LOCAL_DATABASE_URL = 'postgresql://kartuli:kartuli@localhost:5433/kartuli_dzeba';

/** A session not seen by any crawl for this long is taken to be gone from the source. */
export const STALE_AFTER_DAYS = 3;

export interface Feed {
  events: TbilisiEvent[];
  /** The clock the page and its searches run on: fixed for fixtures, build time for live data. */
  now: string;
  /** False for fixtures. Live pages follow the visitor's own clock. */
  live: boolean;
}

export const EVENTS_SQL = `
  SELECT id, source, source_id, url, title_en, title_ka, title_ru, categories, starts_at, ends_at, all_day,
         venue_en, venue_ka, venue_ru, district, price_min_gel, sold_out, image_url, organizer,
         description_en, description_ka, description_ru
  FROM events
  WHERE status = 'scheduled'
    AND coalesce(ends_at, starts_at + interval '3 hours') > $1
    AND last_seen_at > $1 - make_interval(days => $2)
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
  if (source === 'fixtures') return { events: EVENTS, now: MOCK_NOW, live: false };
  if (source !== 'postgres') throw new Error(`EVENTS_SOURCE must be "fixtures" or "postgres", not "${source}"`);

  const now = (options.clock ?? (() => new Date()))();
  const query = options.query ?? (await pgQuery(env.DATABASE_URL || LOCAL_DATABASE_URL));
  const rows = await query(EVENTS_SQL, [now, STALE_AFTER_DAYS]);
  // Events checked in the Studio go over the crawled ones. Those placed in the carousel come first;
  // crawled events with pictures fill the remaining slots.
  const curated = sanityToEvents(await (options.sanityEvents ?? sanityFetch)(), now);
  const crawled = rowsToEvents(rows, now);
  // A page without them would replace a good one, so this is a failed build. Checked before the Studio
  // events go in: a few of those must not hide that the crawls stopped or the database is empty.
  if (crawled.length === 0) {
    throw new Error(
      `No crawled events that are upcoming and were seen in the last ${STALE_AFTER_DAYS} days: run the crawlers. Refusing to build`,
    );
  }
  const merged = foldRepeats(mergeSanityEvents(crawled, curated));
  const events = pickFeatured(merged, Math.max(0, 5 - merged.filter((e) => e.featured).length));
  return { events, now: now.toISOString(), live: true };
}
