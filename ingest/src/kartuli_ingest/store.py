"""Writes events into the Postgres event store (db/init/001_schema.sql).

Each SourceEvent becomes one row, keyed by (source, source_id). A crawl upserts what it saw:
new sessions are inserted, known ones get their current price, sold-out flag and status, and
`last_seen_at` moves to now. Titles, venue names and other descriptive fields are only filled
in, never blanked, so a crawl that missed one language page loses nothing. `first_seen_at` is never overwritten. `district` comes from the coordinates (districts.py).
"""

from __future__ import annotations

import logging
import os
import re
import time
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from typing import Any

import psycopg

from .common import merge_languages
from .districts import district_for
from .models import LocalizedText, SourceEvent

#: The local Docker database (`npm run db:up`); set DATABASE_URL for any other.
LOCAL_DATABASE_URL = "postgresql://kartuli:kartuli@localhost:5433/kartuli_dzeba"


logger = logging.getLogger(__name__)


def database_url() -> str:
    return os.environ.get("DATABASE_URL") or LOCAL_DATABASE_URL


def connect_with_retry(
    url: str,
    attempts: int = 4,
    delay: float = 3.0,
    connect: Callable[[str], psycopg.Connection] = psycopg.connect,
    sleep: Callable[[float], None] = time.sleep,
) -> psycopg.Connection:
    """Connects, trying again with growing pauses: a cloud database may be waking up or restarting.

    Only the connection is retried. Once connected, a failure while writing is a real error, and the
    upsert runs in one transaction that is rolled back, so there is nothing to repair.
    """
    for attempt in range(1, attempts + 1):
        try:
            return connect(url)
        except psycopg.OperationalError as err:
            if attempt == attempts:
                raise
            wait = delay * attempt
            logger.warning("database not reachable (%s); retrying in %.0fs", str(err).strip().splitlines()[0], wait)
            sleep(wait)
    raise AssertionError("unreachable")


#: Our categories (CATEGORIES in src/data/events.ts) for each source's own category slug; the
#: first is primary. An empty list means "deliberately none" (we have no sport or festival
#: category). A slug that is not listed at all is reported at the end of a crawl, so a new
#: category on a site gets noticed.
CATEGORY_MAP: dict[str, dict[str, list[str]]] = {
    "biletebi.ge": {
        "concerts": ["music"],
        "theatres": ["theatre"],
        "circus": ["family"],
        "sabavshvo": ["family"],
        "education": ["talks"],
        "sport": [],
    },
    "tkt.ge": {
        "concerts": ["music"],
        "theatre": ["theatre"],
        "opera": ["theatre", "music"],
        "kids": ["family"],
        "standup": ["comedy"],
        "masterclass": ["talks"],
        "conferences": ["talks"],
        "hobby": ["talks"],
        "festival": [],
        "newyear": [],
        "sport": [],
    },
    "events.tbiliseli.com": {
        "concert": ["music"],
        "exhibition": ["art"],
        "theatre": ["theatre"],
        "party": ["nightlife"],
        "kids": ["family"],
        "cinema": ["film"],
        "lecture": ["lecture"],
        "festival": [],
        "sport": [],
        "other": [],
    },
    "calendar.ge": {
        "concert": ["music"],
        "polyphony": ["music"],
        "opera-ballet": ["theatre", "music"],
        "theatre": ["theatre"],
        "dance": ["theatre"],
        "film": ["film"],
        "kids": ["family"],
        "nightlife": ["nightlife"],
        "wine": ["drinks"],
        "food-supra": ["food"],
        "markets-fairs": ["market"],
        "business-networking": ["talks"],
        "conference": ["talks"],
        "community": [],
        "festival": [],
        "sport": [],
        "holidays-traditions": [],
        "religious-holiday": [],
    },
    "tbilisievents.ge": {
        "live-music": ["music"],
        "kids": ["family"],
        "theatre": ["theatre"],
        "nightlife": ["nightlife"],
        "art": ["art"],
        "social": [],
        "workshops": [],
    },
    "tsnobari.ge": {
        "classical": ["music"],
        "jazz": ["music"],
        "electronic": ["music"],
        "live-music": ["music"],
        "family": ["family"],
        "with-kids": ["family"],
        "quests": [],
        "culture": [],
    },
    "mertskhali.ge": {
        "concerts": ["music"],
        "theatre": ["theatre"],
        "opera and ballet": ["theatre", "music"],
        "kids": ["family"],
        "conferences": ["talks"],
        "education": ["talks"],
        "masterclasses": [],
        "hobby": [],
        "sport": [],
        "tourism": [],
    },
    # Guided city tours.
    "engineer-history.com": {"peshehodnye": ["tour"], "303": ["tour"], "50": ["tour"]},
    "fomocinema.ge": {"film": ["film"]},
    "cavea.ge": {"film": ["film"]},
}


#: Sellers file a market under whatever category they have (a concert, a masterclass, kids), so the
#: title decides. The family tag is kept when the seller made it one.
_MARKET_RE = re.compile(
    r"\bmarkets?\b|\bbazaar\b|\bswaps?\b|\bflea\b|craft fair|ბაზრობ|маркет(?:ы|а|е|ом)?\b|ярмарк|барахолк|свап|своп",
    re.IGNORECASE,
)


def categories_for(source: str, source_category: str | None, title: str | None = None) -> list[str]:
    mapped = list(CATEGORY_MAP.get(source, {}).get(source_category or "", []))
    if title and _MARKET_RE.search(title):
        return ["market", *[c for c in mapped if c == "family"]]
    return mapped


def unmapped_categories(events: Iterable[SourceEvent]) -> dict[tuple[str, str], int]:
    """Source category slugs that CATEGORY_MAP doesn't list, with how many sessions use each."""
    counts: dict[tuple[str, str], int] = {}
    for e in events:
        if e.source_category and e.source_category not in CATEGORY_MAP.get(e.source, {}):
            key = (e.source, e.source_category)
            counts[key] = counts.get(key, 0) + 1
    return counts


def _any_lang(t: LocalizedText | None) -> str | None:
    """English, else Georgian, else Russian, for single-language columns."""
    if not t:
        return None
    return t.get("en") or t.get("ka") or t.get("ru")


def to_row(e: SourceEvent) -> dict[str, Any]:
    return {
        "source": e.source,
        "source_id": e.source_id,
        "url": e.url,
        "title_en": e.title.get("en"),
        "title_ka": e.title.get("ka"),
        "title_ru": e.title.get("ru"),
        "source_category": e.source_category,
        "categories": categories_for(e.source, e.source_category, _any_lang(e.title)),
        "starts_at": e.start,
        "ends_at": e.end,
        "all_day": e.all_day,
        "venue_en": e.venue.get("en"),
        "venue_ka": e.venue.get("ka"),
        "venue_ru": e.venue.get("ru"),
        "venue_address": _any_lang(e.venue_address),
        "lat": e.geo.lat if e.geo else None,
        "lng": e.geo.lng if e.geo else None,
        "district": district_for(e.geo),
        "price_min_gel": e.price_min_gel,
        "price_max_gel": e.price_max_gel,
        "sold_out": e.sold_out,
        "status": e.status,
        "image_url": e.image_url,
        "organizer": e.organizer,
        "description_en": (e.description or {}).get("en"),
        "description_ka": (e.description or {}).get("ka"),
        "description_ru": (e.description or {}).get("ru"),
    }


COLUMNS = list(to_row(SourceEvent("", "", "", {}, None, {}, False)).keys())  # type: ignore[arg-type]
_UPDATED = [c for c in COLUMNS if c not in ("source", "source_id")]
#: Kept when a crawl brings none: a language page that failed this time must not erase the
#: title or venue name that an earlier crawl found.
_KEEP_IF_MISSING = {
    "title_en", "title_ka", "title_ru", "venue_en", "venue_ka", "venue_ru",
    "venue_address", "lat", "lng", "district", "image_url", "organizer",
    "description_en", "description_ka", "description_ru",
}


def _set(column: str) -> str:
    if column in _KEEP_IF_MISSING:
        return f"{column} = COALESCE(EXCLUDED.{column}, events.{column})"
    return f"{column} = EXCLUDED.{column}"


UPSERT_SQL = f"""
    INSERT INTO events ({", ".join(COLUMNS)}, first_url)
    VALUES ({", ".join(f"%({c})s" for c in COLUMNS)}, %(url)s)
    ON CONFLICT (source, source_id) DO UPDATE SET
      {", ".join(_set(c) for c in _UPDATED)},
      first_url = COALESCE(events.first_url, events.url),
      last_seen_at = now()
    RETURNING (xmax = 0) AS inserted
"""


@dataclass
class UpsertResult:
    inserted: int = 0
    updated: int = 0
    #: Records left out because they have no title in any language (the schema requires one).
    skipped: int = 0


def upsert_events(conn: psycopg.Connection, events: Iterable[SourceEvent]) -> UpsertResult:
    """Upserts events in one transaction. Records of the same session are merged across
    languages first, so each row is written once."""
    result = UpsertResult()
    rows = []
    conn.execute("ALTER TABLE events ADD COLUMN IF NOT EXISTS all_day boolean NOT NULL DEFAULT false")
    # The site makes an event's address from it, so it is set once and never updated.
    conn.execute("ALTER TABLE events ADD COLUMN IF NOT EXISTS first_url text")
    for e in merge_languages(events):
        if not any(e.title.values()):
            result.skipped += 1
            continue
        rows.append(to_row(e))
    with conn.transaction(), conn.cursor() as cur:
        for row in rows:
            cur.execute(UPSERT_SQL, row)
            inserted = cur.fetchone()
            if inserted and inserted[0]:
                result.inserted += 1
            else:
                result.updated += 1
    return result
