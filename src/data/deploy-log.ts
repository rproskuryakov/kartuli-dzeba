/**
 * The record of what each deploy had on the site, which nothing else keeps: Postgres knows what was
 * crawled, not what was published. `site_deploys` has a row per deploy; `site_pages` one per event
 * page, with when it was first and last listed as upcoming and every session it was listed with, so
 * Search Console's figures for a page and a day can be set against the days left until the event.
 */
import { lastEnd } from './history.ts';

/** What `/pages.json` says. */
export interface PagesFile {
  builtAt: string;
  demo: boolean;
  ended: number;
  landing: string[];
  events: { id: string; title: string; sessions: string[]; end?: string; aliases?: string[] }[];
}

type Query = (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;

/** Made on demand, so a live database needs no manual step. */
export const CREATE_SQL = `
  CREATE TABLE IF NOT EXISTS site_deploys (
    built_at   timestamptz PRIMARY KEY,
    logged_at  timestamptz NOT NULL DEFAULT now(),
    events     int NOT NULL,   -- upcoming events, one page each
    aliases    int NOT NULL,   -- pages of their other listings
    ended      int NOT NULL,   -- pages of events that are over
    landing    int NOT NULL,   -- category and district pages
    added      int NOT NULL,   -- events not in the deploy before
    expired    int NOT NULL,   -- gone since the deploy before because they are over
    withdrawn  int NOT NULL    -- gone since the deploy before for another reason
  );
  CREATE TABLE IF NOT EXISTS site_pages (
    id            text PRIMARY KEY,         -- the page is /events/<id>/
    canonical     text NOT NULL,            -- the id its canonical link names; its own for a main page
    title         text NOT NULL,
    sessions      timestamptz[] NOT NULL,   -- every start it was ever listed with
    ends_at       timestamptz NOT NULL,     -- when the last session is over
    first_listed  timestamptz NOT NULL,     -- built_at of the first and last deploy that had it as upcoming
    last_listed   timestamptz NOT NULL
  )`;

const UPSERT_SQL = `
  INSERT INTO site_pages AS p (id, canonical, title, sessions, ends_at, first_listed, last_listed)
  SELECT id, canonical, title, sessions, ends_at, $2, $2
  FROM jsonb_to_recordset($1::jsonb) AS n(id text, canonical text, title text, sessions timestamptz[], ends_at timestamptz)
  ON CONFLICT (id) DO UPDATE SET
    canonical = excluded.canonical,
    title = excluded.title,
    sessions = (SELECT array_agg(DISTINCT s ORDER BY s) FROM unnest(p.sessions || excluded.sessions) s),
    ends_at = excluded.ends_at,
    last_listed = excluded.last_listed`;

/** Logs one deploy, all or nothing. Null if it, or a later one, is already in the log. */
export async function logDeploy(query: Query, file: PagesFile): Promise<Record<string, unknown> | null> {
  if (file.demo) throw new Error('The site shows demo data; not logged');
  await query('BEGIN');
  try {
    await query(CREATE_SQL);
    // One writer at a time, so two runs can't both count the same changes.
    await query('LOCK TABLE site_deploys IN EXCLUSIVE MODE');
    const before = (await query('SELECT max(built_at) AS at, max(built_at) >= $1 AS logged FROM site_deploys', [file.builtAt])).rows[0]!;
    if (before.logged) {
      await query('ROLLBACK');
      return null;
    }
    const listed = await query('SELECT id FROM site_pages WHERE last_listed = $1 AND canonical = id', [before.at]);
    const pages = file.events.flatMap((e) => {
      const ends_at = lastEnd({ start: e.sessions[0]!, moreStarts: e.sessions.slice(1), end: e.end });
      return [e.id, ...(e.aliases ?? [])].map((id) => ({ id, canonical: e.id, title: e.title, sessions: e.sessions, ends_at }));
    });
    await query(UPSERT_SQL, [JSON.stringify(pages), file.builtAt]);
    const { rows } = await query(
      `INSERT INTO site_deploys (built_at, events, aliases, ended, landing, added, expired, withdrawn)
       SELECT $1, $2, $3, $4, $5,
         count(*) FILTER (WHERE last_listed = $1 AND NOT was),
         count(*) FILTER (WHERE last_listed < $1 AND was AND ends_at <= $1),
         count(*) FILTER (WHERE last_listed < $1 AND was AND ends_at > $1)
       FROM (SELECT *, id = ANY($6::text[]) AS was FROM site_pages WHERE canonical = id) p
       RETURNING *`,
      [file.builtAt, file.events.length, pages.length - file.events.length, file.ended, file.landing.length, listed.rows.map((r) => r.id)],
    );
    await query('COMMIT');
    return rows[0]!;
  } catch (err) {
    await query('ROLLBACK');
    throw err;
  }
}
