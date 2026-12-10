"""tkt.ge page parsing. The spider (spiders/tkt.py) does the fetching and rendering.

Discovery: one sitemap per category and language lists that category's shows, such as
/en/concerts/sitemap.xml with entries like /en/show/33586/keto-and-kote. Georgian pages have no
language prefix; Russian ones use /ru/. Sitemaps are plain XML and need no browser.

Event data: a show page arrives as an empty Next.js shell. The browser fetches the show from
tkt.ge's private API and only then writes schema.org JSON-LD into the page: one `Event` (or
`MusicEvent`, `TheaterEvent`, …) per session, each with an `@id` ending in `#event-<session id>`.
That session id is the same in every language. This parser reads only that public JSON-LD, from
pages rendered by a headless browser. Nothing here calls the private API, as
docs/system-design.md says.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlsplit

from .common import (
    all_sold_out,
    clean_description,
    first,
    json_ld_items,
    is_schema_event,
    num,
    offers_of,
    schema_status,
    sitemap_locs,
    text,
    to_tbilisi,
)
from .models import Geo, SourceEvent

SOURCE = "tkt.ge"
ORIGIN = "https://tkt.ge"

#: Category sitemaps crawled by default, in order of preference: a show listed in several keeps
#: the first. Left out: `international` (shows abroad), `batumi` (another city), `movies`
#: (cinema sessions), `museum`, `railway`, `transport`, `tourism`, and the organisers' sitemaps.
DEFAULT_CATEGORIES = (
    "concerts",
    "theatre",
    "opera",
    "festival",
    "kids",
    "standup",
    "sport",
    "masterclass",
    "hobby",
    "newyear",
    "conferences",
)

_PATH_PREFIX = {"ka": "", "en": "en/", "ru": "ru/"}


def category_sitemap_url(category: str, lang: str) -> str:
    return f"{ORIGIN}/{_PATH_PREFIX[lang]}{category}/sitemap.xml"


@dataclass(frozen=True)
class ShowRef:
    url: str
    lang: str  # "en", "ka" or "ru"
    show_id: str
    slug: str


_LANG_RE = re.compile(r"[a-z]{2}")


def show_ref(url: str) -> ShowRef | None:
    """Splits a show URL into language, show id and slug; None for any other URL or language."""
    try:
        parts_url = urlsplit(url)
    except ValueError:
        return None
    if parts_url.hostname not in ("tkt.ge", "www.tkt.ge"):
        return None
    parts = [p for p in parts_url.path.split("/") if p]
    lang = "ka"
    if parts and _LANG_RE.fullmatch(parts[0]):
        prefix = parts.pop(0)
        if prefix not in ("en", "ru"):
            return None
        lang = prefix
    if len(parts) < 2 or parts[0] != "show" or not parts[1].isdigit():
        return None
    return ShowRef(
        url=f"{ORIGIN}{parts_url.path}", lang=lang, show_id=parts[1], slug=parts[2] if len(parts) > 2 else ""
    )


def parse_show_sitemap(xml: str) -> list[ShowRef]:
    """The show pages in a category sitemap. Venue and category pages are skipped."""
    return [ref for loc in sitemap_locs(xml) if (ref := show_ref(loc))]


def _place(location: Any) -> tuple[str | None, str | None, Geo | None]:
    """Name, street address and coordinates of a schema.org location."""
    if not isinstance(location, dict):
        return text(location), None, None
    address = location.get("address")
    if isinstance(address, dict):
        street = ", ".join(
            p for p in (text(address.get("streetAddress")), text(address.get("addressLocality"))) if p
        ) or None
    else:
        street = text(address)
    geo = location.get("geo") if isinstance(location.get("geo"), dict) else {}
    lat, lng = num(geo.get("latitude")), num(geo.get("longitude"))
    return text(location.get("name")), street, Geo(lat, lng) if lat is not None and lng is not None else None


def _prices(offers: list[dict[str, Any]]) -> list[float]:
    return [p for o in offers for key in ("price", "lowPrice", "highPrice") if (p := num(o.get(key))) is not None]


_SESSION_RE = re.compile(r"#event-(\d+)$")


def parse_show_page(page: str, url: str, category: str | None = None) -> list[SourceEvent]:
    """Parses a rendered show page into one record per session, in the page's own language.

    `category` is the sitemap the page came from; the page itself does not name one. A page
    rendered before its scripts finished has no JSON-LD and gives an empty list.
    """
    ref = show_ref(url)
    if not ref:
        return []
    records: dict[str, SourceEvent] = {}
    for item in filter(is_schema_event, json_ld_items(page)):
        start = to_tbilisi(item.get("startDate"))
        title = text(item.get("name"))
        if not start or not title:
            continue
        session = _SESSION_RE.search(text(item.get("@id")) or "")
        source_id = f"show/{ref.show_id}#{session.group(1) if session else start.isoformat()}"
        if source_id in records:
            continue

        offers = offers_of(item)
        prices = _prices(offers)
        venue, address, geo = _place(item.get("location"))
        end = to_tbilisi(item.get("endDate"))
        records[source_id] = SourceEvent(
            source=SOURCE,
            source_id=source_id,
            url=ref.url,
            title={ref.lang: title},
            source_category=category,
            start=start,
            end=end if end and end > start else None,
            venue={ref.lang: venue} if venue else {},
            venue_address={ref.lang: address} if address else None,
            geo=geo,
            sold_out=all_sold_out(offers),
            status=schema_status(item.get("eventStatus")),
            price_min_gel=min(prices) if prices else None,
            price_max_gel=max(prices) if prices else None,
            image_url=text(first(item.get("image"))),
            description={ref.lang: d} if (d := clean_description(item.get("description"))) else None,
        )
    return sorted(records.values(), key=lambda r: r.start)
