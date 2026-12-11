"""Tbiliseli Events (events.tbiliseli.com): a city events calendar, read from its own pages.

Its sitemap lists the current event pages; each page has one schema.org `Event` as JSON-LD (start,
venue with address and coordinates, a link). The page does not say what kind of event it is, but the
list page does: every card has a category label. So the spider reads the list page once for
`slug -> category`, then each event page, and one page is one `SourceEvent`. The site mixes
concerts, parties, lectures, swaps, markets and charity events, in Russian, Georgian and English as
the organiser wrote them. Spiders in `spiders/` only fetch.
"""

from __future__ import annotations

import re
from typing import Any

from .common import (
    all_sold_out,
    as_list,
    clean_description,
    first,
    is_schema_event,
    json_ld_items,
    num,
    offers_of,
    schema_status,
    sitemap_locs,
    text,
    to_tbilisi,
)
from .models import Geo, LocalizedText, SourceEvent

SOURCE = "events.tbiliseli.com"
ORIGIN = "https://events.tbiliseli.com"
LIST_URL = ORIGIN + "/?all=1&lang=en"
SITEMAP_URL = ORIGIN + "/sitemap.xml"

#: The category label on a card of the English list page -> our slug for it (see CATEGORY_MAP in store.py).
CATEGORY_LABELS = {
    "concert": "concert",
    "exhibition": "exhibition",
    "theatre / performance": "theatre",
    "festival": "festival",
    "party": "party",
    "for kids": "kids",
    "cinema / screening": "cinema",
    "lecture / workshop": "lecture",
    "sport": "sport",
    "other": "other",
}

_CARD = re.compile(r'<article class="card">(.*?)</article>', re.S)
_CARD_SLUG = re.compile(r'href="/e/([a-z0-9-]+)(?:\?[^"]*)?"')
_CARD_CATEGORY = re.compile(r'<span class="cat">([^<]*)</span>')
_EVENT_URL = re.compile(r"^" + re.escape(ORIGIN) + r"/e/([a-z0-9-]+)$")
_GEORGIAN = re.compile("[Ⴀ-ჿ]")
_CYRILLIC = re.compile("[Ѐ-ӿ]")


def card_categories(list_page: str) -> dict[str, str]:
    """`slug -> category slug` from the cards of the list page. A label we don't know is kept as it
    is written (lowercased), so the pipeline reports it as unmapped instead of losing it."""
    found: dict[str, str] = {}
    for card in _CARD.findall(list_page):
        slug, label = _CARD_SLUG.search(card), _CARD_CATEGORY.search(card)
        if slug and label:
            name = label.group(1).strip().lower()
            found.setdefault(slug.group(1), CATEGORY_LABELS.get(name, name))
    return found


def event_urls(sitemap: str) -> list[str]:
    """The event pages in the sitemap, once each (its language alternates are not event pages)."""
    seen: dict[str, None] = {}
    for loc in sitemap_locs(sitemap):
        loc = loc.split("?")[0].rstrip("/")
        if _EVENT_URL.match(loc):
            seen.setdefault(loc, None)
    return list(seen)


def language_of(value: str) -> str:
    """The language the organiser wrote in, by script: the site does not label it."""
    if _GEORGIAN.search(value):
        return "ka"
    return "ru" if _CYRILLIC.search(value) else "en"


def _localized(value: str | None) -> LocalizedText | None:
    return {language_of(value): value} if value else None


def _geo(place: dict[str, Any]) -> Geo | None:
    geo = place.get("geo")
    if not isinstance(geo, dict):
        return None
    lat, lng = num(geo.get("latitude")), num(geo.get("longitude"))
    return Geo(lat, lng) if lat is not None and lng is not None else None


def _price(offers: list[dict[str, Any]]) -> float | None:
    prices = [p for o in offers if (p := num(o.get("price"))) is not None]
    return min(prices) if prices else None


def parse_event_page(page: str, url: str, category: str | None) -> list[SourceEvent]:
    """The event of one page (none when it has no usable `Event`, or is online-only)."""
    match = _EVENT_URL.match(url.split("?")[0].rstrip("/"))
    if not match:
        return []
    slug = match.group(1)
    for item in filter(is_schema_event, json_ld_items(page)):
        if "OnlineEventAttendanceMode" in str(item.get("eventAttendanceMode") or ""):
            continue
        start, title = to_tbilisi(item.get("startDate")), text(item.get("name"))
        if not start or not title:
            continue
        place = item.get("location") if isinstance(item.get("location"), dict) else {}
        venue = text(place.get("name"))
        if not venue:
            continue
        address = place.get("address")
        address = text(address.get("streetAddress")) if isinstance(address, dict) else text(address)
        offers = offers_of(item)
        end = to_tbilisi(item.get("endDate"))
        organizer = item.get("organizer")
        organizer = text(organizer.get("name")) if isinstance(organizer, dict) else text(organizer)
        description = clean_description(item.get("description"))
        return [
            SourceEvent(
                source=SOURCE,
                source_id=slug,
                url=f"{ORIGIN}/e/{slug}",
                title=_localized(title) or {},
                source_category=category,
                start=start,
                end=end if end and end > start else None,
                venue=_localized(venue) or {},
                venue_address=_localized(address),
                geo=_geo(place),
                sold_out=all_sold_out(offers),
                status=schema_status(item.get("eventStatus")),
                price_min_gel=_price(offers),
                image_url=text(first(item.get("image"))),
                # The site's own name as organiser says nothing about who runs the event.
                organizer=None if organizer in (None, "Tbiliseli Events") else organizer,
                description={language_of(description): description} if description else None,
            )
        ]
    return []
