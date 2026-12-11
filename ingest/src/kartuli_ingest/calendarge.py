"""calendar.ge: a Georgian events calendar (concerts, theatre, markets, choirs, holidays) read from
its own pages.

Its sitemap lists every event page in English, Georgian and Russian, for Georgia and for Georgian
events abroad. The spider reads the English pages only. Each has one schema.org `Event` as JSON-LD
(start in UTC, venue with street address and city, an organiser link) and a visible "Category" line
that names the site's category. The JSON-LD description is boilerplate ("Name (markets & fairs) at
Venue...") and is not kept; neither is the price, which the pages don't give. Spiders in `spiders/`
only fetch.
"""

from __future__ import annotations

import re
from typing import Any

from .common import as_list, first, is_schema_event, json_ld_items, schema_status, sitemap_locs, text, to_tbilisi
from .models import SourceEvent
from .tbiliseli import language_of

SOURCE = "calendar.ge"
ORIGIN = "https://calendar.ge"
SITEMAP_URL = ORIGIN + "/sitemap.xml"

_EVENT_URL = re.compile(r"^" + re.escape(ORIGIN) + r"/en/e/([a-z0-9-]+)$")
_CATEGORY = re.compile(r"<dt>Category</dt>\s*<dd>\s*<a [^>]*href=\"[^\"]*[?&]cat=([a-z0-9-]+)\"")
#: A start with a time ("2026-12-12T16:00:00Z"); a bare date is a holiday with no hour or place.
_HAS_TIME = re.compile(r"T\d{2}:\d{2}")
_TBILISI = re.compile(r"^(?:tbilisi|tiflis|თბილისი|тбилиси)$", re.IGNORECASE)


def event_urls(sitemap: str) -> list[str]:
    """The English event pages in the sitemap, once each."""
    seen: dict[str, None] = {}
    for loc in sitemap_locs(sitemap):
        loc = loc.split("?")[0].rstrip("/")
        if _EVENT_URL.match(loc):
            seen.setdefault(loc, None)
    return list(seen)


def has_event(page: str) -> bool:
    """Does the page carry an `Event` at all? A page with one that is outside Tbilisi was read fine;
    the crawl's health check must not count it as an empty page (most of the sitemap is abroad)."""
    return any(is_schema_event(item) for item in json_ld_items(page))


def page_category(page: str) -> str | None:
    match = _CATEGORY.search(page)
    return match.group(1) if match else None


def parse_event_page(page: str, url: str) -> list[SourceEvent]:
    """The event of one page: none when it is outside Tbilisi, has no start time or venue, or is online."""
    match = _EVENT_URL.match(url.split("?")[0].rstrip("/"))
    if not match:
        return []
    slug = match.group(1)
    for item in filter(is_schema_event, json_ld_items(page)):
        if "OnlineEventAttendanceMode" in str(item.get("eventAttendanceMode") or ""):
            continue
        raw_start, title = text(item.get("startDate")), text(item.get("name"))
        start = to_tbilisi(raw_start)
        place = item.get("location") if isinstance(item.get("location"), dict) else {}
        venue = text(place.get("name"))
        address = place.get("address") if isinstance(place.get("address"), dict) else {}
        city = text(address.get("addressLocality"))
        if not (raw_start and _HAS_TIME.search(raw_start) and start and title and venue):
            continue
        if not city or not _TBILISI.match(city.strip()):
            continue  # the calendar also lists Georgian acts playing in Germany, the US and Batumi
        street = text(address.get("streetAddress"))
        end = to_tbilisi(item.get("endDate"))
        return [
            SourceEvent(
                source=SOURCE,
                source_id=slug,
                url=f"{ORIGIN}/en/e/{slug}",
                title={language_of(title): title},
                source_category=page_category(page),
                start=start,
                end=end if end and end > start else None,
                venue={language_of(venue): venue},
                venue_address={"en": ", ".join(p for p in (street, city) if p)},
                sold_out=False,
                status=schema_status(item.get("eventStatus")),
                image_url=_image(item),
            )
        ]
    return []


def _image(item: dict[str, Any]) -> str | None:
    """The page's own picture, unless it is the site's stock one (`/img/e/event.jpg`)."""
    image = text(first(as_list(item.get("image"))))
    return None if not image or image.endswith("/img/e/event.jpg") else image
