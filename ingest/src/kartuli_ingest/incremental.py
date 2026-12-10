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

CREATE_SQL = """
    CREATE TABLE IF NOT EXISTS crawled_pages (
      source text NOT NULL,
      url text NOT NULL,
      fetched_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (source, url)
    )
"""


def fresh_pages(conn: psycopg.Connection, source: str, max_age_hours: float) -> set[str]:
    """URLs of `source` fetched less than `max_age_hours` ago."""
    if max_age_hours <= 0:
        return set()
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(CREATE_SQL)
        cur.execute(
            "SELECT url FROM crawled_pages WHERE source = %s AND fetched_at > now() - make_interval(hours => %s)",
            (source, max_age_hours),
        )
        return {row[0] for row in cur.fetchall()}


def record_pages(conn: psycopg.Connection, source: str, urls: Iterable[str]) -> int:
    """Marks pages as fetched now. Call inside the transaction that wrote their events."""
    rows = [(source, u) for u in set(urls)]
    with conn.cursor() as cur:
        cur.execute(CREATE_SQL)
        cur.executemany(
            "INSERT INTO crawled_pages (source, url) VALUES (%s, %s) "
            "ON CONFLICT (source, url) DO UPDATE SET fetched_at = now()",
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
