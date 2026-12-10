"""Incremental crawling: remember which event pages were fetched, and skip them while they're fresh.

Both sites list every event page in their sitemaps (tkt.ge's `lastmod` is always today's date, so
it can't say what changed). Instead each crawl records the pages it fetched in `crawled_pages`;
the next one leaves out pages fetched less than `RECRAWL_AFTER_HOURS` ago (default 20) and so
fetches new pages plus the ones due for a refresh. `-s RECRAWL_AFTER_HOURS=0` crawls everything.

Pages that gave no sessions are recorded too, so ended events are not re-read every run. A page
is recorded only after the crawl's database write succeeded, so a failed run is simply redone.
If the database can't be read, everything is crawled.
"""

from __future__ import annotations

import logging
from collections.abc import Iterable

import psycopg

from .store import connect_with_retry, database_url

logger = logging.getLogger(__name__)

DEFAULT_RECRAWL_AFTER_HOURS = 20.0
#: A page that failed to load (a tour or museum page that never shows event data, say) is left alone
#: this long, because retrying it costs about a minute of timeouts on every run.
FAILED_RETRY_AFTER_HOURS = 72.0
#: Failures are remembered only if they are a small part of the crawl, so that an outage or a block
#: doesn't hide every page for days.
MAX_FAILED_SHARE = 0.2

CREATE_SQL = """
    CREATE TABLE IF NOT EXISTS crawled_pages (
      source text NOT NULL,
      url text NOT NULL,
      fetched_at timestamptz NOT NULL DEFAULT now(),
      ok boolean NOT NULL DEFAULT true,
      PRIMARY KEY (source, url)
    );
    ALTER TABLE crawled_pages ADD COLUMN IF NOT EXISTS ok boolean NOT NULL DEFAULT true
"""


def fresh_pages(conn: psycopg.Connection, source: str, max_age_hours: float) -> set[str]:
    """URLs of `source` read less than `max_age_hours` ago, and pages that failed less than
    FAILED_RETRY_AFTER_HOURS ago."""
    if max_age_hours <= 0:
        return set()
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(CREATE_SQL)
        cur.execute(
            "SELECT url FROM crawled_pages WHERE source = %s AND "
            "fetched_at > now() - (CASE WHEN ok THEN %s ELSE %s END) * interval '1 hour'",
            (source, max_age_hours, FAILED_RETRY_AFTER_HOURS),
        )
        return {row[0] for row in cur.fetchall()}


def record_pages(conn: psycopg.Connection, source: str, urls: Iterable[str], ok: bool = True) -> int:
    """Marks pages as fetched now (or, with `ok=False`, as failed). Call inside the transaction
    that wrote their events."""
    rows = [(source, u, ok) for u in set(urls)]
    with conn.cursor() as cur:
        cur.execute(CREATE_SQL)
        cur.executemany(
            "INSERT INTO crawled_pages (source, url, ok) VALUES (%s, %s, %s) "
            "ON CONFLICT (source, url) DO UPDATE SET fetched_at = now(), ok = EXCLUDED.ok",
            rows,
        )
    return len(rows)


def load_fresh_pages(source: str, max_age_hours: float) -> set[str]:
    """`fresh_pages` on its own connection; empty (crawl everything) if the database is unreachable."""
    if max_age_hours <= 0:
        return set()
    try:
        with connect_with_retry(database_url(), attempts=2, delay=1.0) as conn:
            return fresh_pages(conn, source, max_age_hours)
    except Exception as exc:
        logger.warning("%s: can't read crawled pages (%s); crawling everything", source, exc)
        return set()
