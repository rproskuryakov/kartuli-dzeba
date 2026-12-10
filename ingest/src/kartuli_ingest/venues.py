"""Coordinates for venues that a ticket page gives none for.

biletebi.ge often has a map link and tkt.ge JSON-LD has coordinates, but many theatre pages have
neither. `venue_geo.json` maps a venue name (see `venue_key`) to coordinates: taken from other
pages of the same venue that do have them, and geocoded with OpenStreetMap's Nominatim by
`python -m kartuli_ingest.geocode` (results are checked to lie in Tbilisi, and kept in the file
so a crawl never calls a geocoder).
"""

from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path

from .models import Geo, SourceEvent

VENUE_GEO_FILE = Path(__file__).with_name("venue_geo.json")


def venue_key(name: str) -> str:
    """Lower-case, with punctuation and runs of spaces collapsed: "Theatre ,,Modi Nakhe''" and
    "theatre modi nakhe" are one venue."""
    return re.sub(r"\s+", " ", re.sub(r"[^\w]+", " ", name.casefold())).strip()


@lru_cache(maxsize=1)
def known_venues() -> dict[str, Geo]:
    if not VENUE_GEO_FILE.exists():
        return {}
    raw = json.loads(VENUE_GEO_FILE.read_text(encoding="utf-8"))
    return {k: Geo(v["lat"], v["lng"]) for k, v in raw.items() if v.get("lat") is not None}


def venue_geo(e: SourceEvent) -> Geo | None:
    """The page's own coordinates, else the known ones for its venue name in any language."""
    if e.geo:
        return e.geo
    venues = known_venues()
    for name in e.venue.values():
        if name and (geo := venues.get(venue_key(name))):
            return geo
    return None
