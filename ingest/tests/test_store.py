"""Row mapping, and upserts against a real database when DATABASE_URL is set:

    npm run db:up
    DATABASE_URL=postgresql://kartuli:kartuli@localhost:5433/kartuli_dzeba uv run pytest

Database tests run in a transaction that is rolled back, so they leave no rows behind.
"""

import os
from dataclasses import replace
from datetime import datetime, timezone

import psycopg
import pytest

from kartuli_ingest.common import to_tbilisi
from kartuli_ingest.models import Geo, SourceEvent
from kartuli_ingest.store import categories_for, to_row, unmapped_categories, upsert_events

EVENT = SourceEvent(
    source="tkt.ge",
    # No crawl produces this id, so the test works on a database that already holds real rows.
    source_id="test/show/0#0",
    url="https://tkt.ge/en/show/33586/keto-and-kote",
    title={"en": "Keto and Kote"},
    source_category="opera",
    start=to_tbilisi("2026-12-10T19:00:00+04:00"),
    venue={"en": "Tbilisi Opera and Ballet Theatre"},
    venue_address={"ka": "რუსთაველის გამზირი 25", "en": "Shota Rustaveli Ave. 25, Tbilisi"},
    geo=Geo(41.6984, 44.7984),
    price_min_gel=20,
    price_max_gel=20,
    sold_out=True,
)


def test_source_categories_map_to_ours():
    assert categories_for("tkt.ge", "opera") == ["theatre", "music"]
    assert categories_for("biletebi.ge", "sabavshvo") == ["family"]
    assert categories_for("tkt.ge", "sport") == []
    assert categories_for("tkt.ge", None) == []
    assert categories_for("elsewhere", "concerts") == []


def test_a_market_is_a_market_whatever_the_seller_filed_it_under():
    assert categories_for("biletebi.ge", "concerts", "German Christmas Market at NILO") == ["market"]
    assert categories_for("tkt.ge", "kids", "Christmas Market") == ["market", "family"]
    assert categories_for("tkt.ge", "concerts", "Supermarket Sweep live") == ["music"]
    assert categories_for("tkt.ge", "theatre", "The fairy tale") == ["theatre"]


def test_new_source_categories_are_reported_but_deliberate_gaps_are_not():
    brand_new = replace(EVENT, source_category="cooking")
    sport = replace(EVENT, source_category="sport")
    assert unmapped_categories([EVENT, sport, brand_new, brand_new]) == {("tkt.ge", "cooking"): 2}


def test_a_record_becomes_a_row():
    row = to_row(EVENT)
    assert row["title_ru"] is None
    assert row["venue_ka"] is None
    assert row["ends_at"] is None
    assert row["venue_address"] == "Shota Rustaveli Ave. 25, Tbilisi"
    assert row["categories"] == ["theatre", "music"]
    assert (row["lat"], row["lng"]) == (41.6984, 44.7984)


DATABASE_URL = os.environ.get("DATABASE_URL")


@pytest.fixture
def conn():
    if not DATABASE_URL:
        pytest.skip("DATABASE_URL not set")
    with psycopg.connect(DATABASE_URL) as connection:
        # An outer transaction: upsert_events' own transaction becomes a savepoint inside it.
        with connection.transaction(force_rollback=True):
            yield connection


def test_upsert_inserts_then_updates_in_place(conn):
    untitled = replace(EVENT, source_id="test/show/0#1", title={})
    # The Georgian page of the same session merges into one row.
    georgian = replace(EVENT, title={"ka": "ქეთო და კოტე"}, venue={})
    result = upsert_events(conn, [EVENT, georgian, untitled])
    assert (result.inserted, result.updated, result.skipped) == (1, 0, 1)

    # Backdate first_seen_at; now() doesn't move inside a transaction, so this shows it is kept.
    conn.execute("UPDATE events SET first_seen_at = '2026-11-01T00:00:00Z' WHERE source_id = %s", (EVENT.source_id,))

    relisted = replace(EVENT, sold_out=False, price_max_gel=35, url="https://tkt.ge/show/33586/renamed")
    result = upsert_events(conn, [relisted])
    assert (result.inserted, result.updated) == (0, 1)

    # The link follows the page; the first one stays, because the site's address is made from it.
    urls = conn.execute("SELECT url, first_url FROM events WHERE source_id = %s", (EVENT.source_id,)).fetchone()
    assert urls == ("https://tkt.ge/show/33586/renamed", EVENT.url)

    row = conn.execute(
        "SELECT sold_out, price_max_gel, first_seen_at, starts_at, categories, title_ka "
        "FROM events WHERE source = 'tkt.ge' AND source_id = %s",
        (EVENT.source_id,),
    ).fetchone()
    sold_out, price_max, first_seen, starts_at, categories, title_ka = row
    assert sold_out is False
    assert float(price_max) == 35
    assert first_seen == datetime(2026, 11, 1, tzinfo=timezone.utc)
    assert starts_at == datetime(2026, 12, 10, 15, tzinfo=timezone.utc)
    assert categories == ["theatre", "music"]
    # The second crawl had no Georgian page; the title found earlier is kept.
    assert title_ka == "ქეთო და კოტე"

    found = conn.execute(
        "SELECT count(*) FROM events WHERE source_id = %s AND search @@ websearch_to_tsquery('english', 'kote')",
        (EVENT.source_id,),
    ).fetchone()
    assert found == (1,)


@pytest.mark.skipif(not os.environ.get("DATABASE_URL"), reason="DATABASE_URL not set")
def test_pages_are_fresh_until_they_age_out():
    from kartuli_ingest.incremental import fresh_pages, record_pages

    with psycopg.connect(os.environ["DATABASE_URL"]) as conn:
        try:
            with conn.transaction():
                assert fresh_pages(conn, "test.example", 20.0) == set()  # settings give floats
                record_pages(conn, "test.example", ["https://test.example/a", "https://test.example/b"])
                assert fresh_pages(conn, "test.example", 20) == {"https://test.example/a", "https://test.example/b"}
                assert fresh_pages(conn, "test.example", 0) == set()  # 0 = full crawl
                conn.execute("UPDATE crawled_pages SET fetched_at = now() - interval '2 days' WHERE url LIKE '%/b'")
                assert fresh_pages(conn, "test.example", 20) == {"https://test.example/a"}
                # A failed page is left alone longer than a good one, but not forever.
                record_pages(conn, "test.example", ["https://test.example/c"], ok=False)
                conn.execute("UPDATE crawled_pages SET fetched_at = now() - interval '2 days' WHERE url LIKE '%/c'")
                assert "https://test.example/c" in fresh_pages(conn, "test.example", 20)
                conn.execute("UPDATE crawled_pages SET fetched_at = now() - interval '4 days' WHERE url LIKE '%/c'")
                assert "https://test.example/c" not in fresh_pages(conn, "test.example", 20)
                raise RuntimeError("roll back")
        except RuntimeError:
            pass
