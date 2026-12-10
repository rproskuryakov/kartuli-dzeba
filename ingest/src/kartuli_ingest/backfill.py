"""Fills coordinates and districts on stored rows that lack them, without crawling.

    uv run python -m kartuli_ingest.backfill

Uses the same rules as a crawl: a row without coordinates takes those known for its venue name
(venues.py), and every row with coordinates gets its district (districts.py). Run it after
`python -m kartuli_ingest.geocode` has learned new venues.
"""

from __future__ import annotations

import sys

from .districts import district_for
from .models import Geo
from .store import connect_with_retry, database_url
from .venues import known_venues, venue_key


def main() -> int:
    venues = known_venues()
    with connect_with_retry(database_url()) as conn:
        rows = conn.execute("SELECT id, venue_en, venue_ka, venue_ru, lat, lng, district FROM events").fetchall()
        changed = 0
        with conn.transaction():
            for row_id, en, ka, ru, lat, lng, district in rows:
                geo = Geo(lat, lng) if lat is not None else next(
                    (venues[k] for n in (en, ka, ru) if n and (k := venue_key(n)) in venues), None
                )
                new = district_for(geo)
                if geo and lat is None or new != district and new is not None:
                    conn.execute(
                        "UPDATE events SET lat = COALESCE(lat, %s), lng = COALESCE(lng, %s), district = COALESCE(%s, district) WHERE id = %s",
                        (geo.lat if geo else None, geo.lng if geo else None, new, row_id),
                    )
                    changed += 1
    print(f"{changed} of {len(rows)} rows updated")
    return 0


if __name__ == "__main__":
    sys.exit(main())
