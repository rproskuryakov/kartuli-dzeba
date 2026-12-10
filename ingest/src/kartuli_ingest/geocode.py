"""Fills `venue_geo.json` for the venues of upcoming events that have no coordinates.

    uv run python -m kartuli_ingest.geocode            # query Nominatim for the unknown ones
    uv run python -m kartuli_ingest.geocode --dry-run  # only list them

Venues that other rows of the database give coordinates for are copied (the median of those
rows). The rest are looked up with OpenStreetMap's Nominatim at its allowed rate of one request a
second, and only a result inside Tbilisi is kept. Each entry records where it came from, so a wrong
one can be spotted and fixed by hand; entries already in the file are never queried again, and a
venue that gave nothing is stored with null coordinates so it isn't retried.
"""

from __future__ import annotations

import json
import statistics
import sys
import time
import urllib.parse
import urllib.request
from typing import Any

import psycopg

from .models import Geo
from .place import geo_in_tbilisi
from .store import connect_with_retry, database_url
from .venues import VENUE_GEO_FILE, venue_key

NOMINATIM = "https://nominatim.openstreetmap.org/search"
USER_AGENT = "kartuli-dzeba-crawler/0.1"


def lookup(name: str) -> dict[str, Any] | None:
    url = f"{NOMINATIM}?{urllib.parse.urlencode({'q': f'{name}, Tbilisi', 'format': 'json', 'limit': 3, 'accept-language': 'en'})}"
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": USER_AGENT}), timeout=20) as r:
        for hit in json.load(r):
            geo = Geo(float(hit["lat"]), float(hit["lon"]))
            if geo_in_tbilisi(geo):
                return {"lat": geo.lat, "lng": geo.lng, "source": "nominatim", "matched": hit.get("display_name", "")[:120]}
    return None


def main(argv: list[str]) -> int:
    dry = "--dry-run" in argv
    known: dict[str, dict[str, Any]] = (
        json.loads(VENUE_GEO_FILE.read_text(encoding="utf-8")) if VENUE_GEO_FILE.exists() else {}
    )
    with connect_with_retry(database_url()) as conn:
        rows = conn.execute(
            "SELECT venue_en, venue_ka, venue_ru, lat, lng FROM events WHERE starts_at > now() - interval '1 day'"
        ).fetchall()
    names: dict[str, str] = {}
    coords: dict[str, list[tuple[float, float]]] = {}
    for en, ka, ru, lat, lng in rows:
        for name in (en, ka, ru):
            if name:
                key = venue_key(name)
                names.setdefault(key, name)
                if lat is not None:
                    coords.setdefault(key, []).append((lat, lng))
    for key, points in coords.items():
        if key not in known:
            known[key] = {
                "lat": statistics.median(p[0] for p in points),
                "lng": statistics.median(p[1] for p in points),
                "source": "pages",
            }
    todo = [(k, n) for k, n in names.items() if k not in known]
    print(f"{len(known)} venues known, {len(todo)} to look up")
    for key, name in todo:
        if dry:
            print("  ", name)
            continue
        time.sleep(1.1)
        try:
            found = lookup(name)
        except Exception as exc:  # network trouble: leave it for the next run
            print(f"  {name}: {exc}")
            continue
        known[key] = found or {"lat": None, "lng": None, "source": "nominatim", "matched": None}
        print(f"  {name} -> {found and (found['lat'], found['lng'], found['matched'])}")
    if not dry:
        VENUE_GEO_FILE.write_text(json.dumps(known, ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
