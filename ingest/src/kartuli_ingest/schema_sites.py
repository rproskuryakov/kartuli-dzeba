"""Four sites that publish their events as schema.org `Event` JSON-LD, read with one parser:

- tbilisievents.ge: a curated what's-on list. Each English page has its event; the category comes
  from the section pages (`/live-music/`, `/kids/`, ...) that list it.
- tsnobari.ge: a Georgian-language city guide (theatre, concerts, kids). Each session is its own page
  (`...-2026-12-13-1300`) and its ticket link is the seller's page, which every session of a show
  shares; that link is used as the event URL so the sessions group into one card, as they do for
  the ticket sites. The only category hints are mood keywords.
- mertskhali.ge: a ticket seller. Its month hubs (`/en/events/2026-12`) list the events of a month;
  the page's `keywords` is the category.
- happeningnext.com: a global listing; its `/tbilisi` page embeds about twenty events as a JSON-LD
  list, with coordinates. Only those with a clock time are kept (a bare date would be a guess).

- keen.events: an aggregator of city events (club nights, concerts, theatre). Its Tbilisi sitemap lists
  every English event page (`/en/tbilisi/event/<id>-<slug>/`); the page's event has time, venue and
  performers, and no category.

A page that gives only a date is stored as an all-day event (see `SourceEvent.all_day`). Spiders in
`spiders/` only fetch.
"""

from __future__ import annotations

import re
from datetime import date, datetime, time, timedelta
from typing import Any
from urllib.parse import urlparse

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
from .models import Geo, SourceEvent
from .tbiliseli import language_of

_TBILISI = re.compile(r"^(?:tbilisi|tiflis|თბილისი|тбилиси)\b", re.IGNORECASE)
_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_HAS_TIME = re.compile(r"T\d{2}:\d{2}")
_SLUG_DATE = re.compile(r"(\d{4}-\d{2}-\d{2})(?:-\d{4})?(?:-\d+)?/?$")
DAY_STARTS, DAY_ENDS = time(5, 0), time(23, 59)


def _day(value: str | None) -> date | None:
    try:
        return date.fromisoformat(value) if value and _DATE.match(value) else None
    except ValueError:
        return None


def parse_schema_event(
    item: dict[str, Any],
    *,
    source: str,
    source_id: str,
    url: str,
    category: str | None = None,
    allow_all_day: bool = True,
) -> SourceEvent | None:
    """One schema.org `Event` as a record; None when it is online, has no venue or time, or the venue's
    city is given and is not Tbilisi. A start with a date only becomes an all-day event."""
    if "OnlineEventAttendanceMode" in str(item.get("eventAttendanceMode") or ""):
        return None
    title = text(item.get("name"))
    place = item.get("location")
    if isinstance(place, str):
        place = {"name": place}
    place = place if isinstance(place, dict) else {}
    venue = text(place.get("name"))
    address = place.get("address") if isinstance(place.get("address"), dict) else {}
    city = text(address.get("addressLocality"))
    if not (title and venue) or (city and not _TBILISI.match(city.strip())):
        return None

    raw_start, raw_end = text(item.get("startDate")), text(item.get("endDate"))
    all_day = bool(raw_start and _DATE.match(raw_start))
    if all_day:
        first_day = _day(raw_start)
        if not allow_all_day or not first_day:
            return None
        last_day = max(first_day, _day(raw_end) or first_day)
        start = to_tbilisi(datetime.combine(first_day, DAY_STARTS).isoformat() + "+04:00")
        end = to_tbilisi(datetime.combine(last_day, DAY_ENDS).isoformat() + "+04:00")
    else:
        start = to_tbilisi(raw_start) if raw_start and _HAS_TIME.search(raw_start) else None
        end = to_tbilisi(raw_end) if raw_end and _HAS_TIME.search(raw_end) else None
    if not start:
        return None

    street = text(address.get("streetAddress")) or (text(place.get("address")) if isinstance(place.get("address"), str) else None)
    offers = offers_of(item)
    prices = [p for o in offers if (p := num(o.get("price"))) is not None]
    if item.get("isAccessibleForFree") is True and not prices:
        prices = [0.0]
    geo = place.get("geo") if isinstance(place.get("geo"), dict) else {}
    lat, lng = num(geo.get("latitude")), num(geo.get("longitude"))
    organizer = first(as_list(item.get("organizer")))
    organizer = text(organizer.get("name")) if isinstance(organizer, dict) else text(organizer)
    description = clean_description(item.get("description"))
    lang = language_of(title)
    return SourceEvent(
        source=source,
        source_id=source_id,
        url=url,
        title={lang: title},
        start=start,
        end=end if end and end > start else None,
        all_day=all_day,
        venue={language_of(venue): venue},
        venue_address={language_of(street): street} if street else None,
        geo=Geo(lat, lng) if lat is not None and lng is not None else None,
        sold_out=all_sold_out(offers),
        status=schema_status(item.get("eventStatus")),
        source_category=category,
        price_min_gel=min(prices) if prices else None,
        image_url=text(first(item.get("image"))),
        organizer=organizer,
        description={lang: description} if description else None,
    )


def page_event(page: str) -> dict[str, Any] | None:
    return next(filter(is_schema_event, json_ld_items(page)), None)


def has_event(page: str) -> bool:
    return page_event(page) is not None


def slug_day(url: str) -> date | None:
    """The date a slug ends with (`...-2026-12-16/`, `...-2026-12-13-1300`)."""
    match = _SLUG_DATE.search(url.split("?")[0])
    return _day(match.group(1)) if match else None


def upcoming(urls: list[str], today: date, days: int) -> list[str]:
    """URLs whose slug date is from yesterday (late-night sessions) to `days` ahead; undated ones are kept."""
    out = []
    for u in urls:
        d = slug_day(u)
        if d is None or today - timedelta(days=1) <= d <= today + timedelta(days=days):
            out.append(u)
    return out


# --- tbilisievents.ge ---------------------------------------------------------------------------

TBILISIEVENTS = "tbilisievents.ge"
TBILISIEVENTS_ORIGIN = "https://tbilisievents.ge"
TBILISIEVENTS_SITEMAP = TBILISIEVENTS_ORIGIN + "/sitemap-index.xml"
#: The section pages that list events, whose slug is the category.
TBILISIEVENTS_SECTIONS = ["live-music", "kids", "theatre", "social", "nightlife", "workshops", "art"]
_TE_EVENT = re.compile(r"^" + re.escape(TBILISIEVENTS_ORIGIN) + r"/events/([a-z0-9-]+)/?$")
_TE_LINK = re.compile(r'href="/events/([a-z0-9-]+)/?"')


def tbilisievents_urls(sitemap: str) -> list[str]:
    """The English event pages of a sitemap (the Russian ones live under /ru/), once each."""
    seen: dict[str, None] = {}
    for loc in sitemap_locs(sitemap):
        if _TE_EVENT.match(loc):
            seen.setdefault(loc.rstrip("/") + "/", None)
    return list(seen)


def tbilisievents_section(page: str) -> list[str]:
    """Slugs of the events a section page lists."""
    return list(dict.fromkeys(_TE_LINK.findall(page)))


def tbilisievents_event(page: str, url: str, category: str | None) -> SourceEvent | None:
    match = _TE_EVENT.match(url.split("?")[0])
    item = page_event(page)
    if not match or not item:
        return None
    return parse_schema_event(item, source=TBILISIEVENTS, source_id=match.group(1), url=TBILISIEVENTS_ORIGIN + f"/events/{match.group(1)}/", category=category)


# --- tsnobari.ge --------------------------------------------------------------------------------

TSNOBARI = "tsnobari.ge"
TSNOBARI_ORIGIN = "https://tsnobari.ge"
TSNOBARI_SITEMAP = TSNOBARI_ORIGIN + "/sitemap-events.xml"
_TS_EVENT = re.compile(r"^" + re.escape(TSNOBARI_ORIGIN) + r"/(?:ka|en|ru)/events/([a-z0-9-]+)$")
#: Mood keywords that name a kind of event, most telling first; the rest ("with-friends", "seated") say nothing.
TSNOBARI_KEYWORDS = ["classical", "jazz", "electronic", "live-music", "quests", "family", "with-kids", "culture"]


def tsnobari_urls(sitemap: str) -> list[str]:
    """English URLs of the events in the sitemap (it lists the Georgian ones), once each."""
    seen: dict[str, None] = {}
    for loc in sitemap_locs(sitemap):
        match = _TS_EVENT.match(loc.split("?")[0])
        if match:
            seen.setdefault(f"{TSNOBARI_ORIGIN}/en/events/{match.group(1)}", None)
    return list(seen)


def tsnobari_event(page: str, url: str) -> SourceEvent | None:
    match = _TS_EVENT.match(url.split("?")[0].rstrip("/"))
    item = page_event(page)
    if not match or not item:
        return None
    keywords = {k.strip() for k in (text(item.get("keywords")) or "").split(",")}
    category = next((k for k in TSNOBARI_KEYWORDS if k in keywords), None)
    # Every session of a show shares the seller's page; using it groups them into one card.
    offer = next((u for o in offers_of(item) if (u := text(o.get("url"))) and u.startswith("https://")), None)
    return parse_schema_event(item, source=TSNOBARI, source_id=match.group(1), url=offer or f"{TSNOBARI_ORIGIN}/en/events/{match.group(1)}", category=category)


# --- mertskhali.ge ------------------------------------------------------------------------------

MERTSKHALI = "mertskhali.ge"
MERTSKHALI_ORIGIN = "https://mertskhali.ge"
_MK_LINK = re.compile(r'href="(/en/events/(?!\d{4}-\d{2}")[a-z0-9-]+)"')
_MK_EVENT = re.compile(r"^" + re.escape(MERTSKHALI_ORIGIN) + r"/en/events/([a-z0-9-]+)$")


def mertskhali_hubs(today: date, months: int = 3) -> list[str]:
    """The month hubs from this month on."""
    out = []
    year, month = today.year, today.month
    for _ in range(months):
        out.append(f"{MERTSKHALI_ORIGIN}/en/events/{year}-{month:02d}")
        year, month = (year + 1, 1) if month == 12 else (year, month + 1)
    return out


def mertskhali_urls(hub: str) -> list[str]:
    return [MERTSKHALI_ORIGIN + p for p in dict.fromkeys(_MK_LINK.findall(hub))]


def mertskhali_event(page: str, url: str) -> SourceEvent | None:
    match = _MK_EVENT.match(url.split("?")[0].rstrip("/"))
    item = page_event(page)
    if not match or not item:
        return None
    category = (text(item.get("keywords")) or "").split(",")[0].strip().lower() or None
    return parse_schema_event(item, source=MERTSKHALI, source_id=match.group(1), url=url.split("?")[0], category=category)


# --- keen.events --------------------------------------------------------------------------------

KEEN = "keen.events"
KEEN_SITEMAP = "https://keen.events/sitemaps/tbilisi-1.xml"
_KEEN_EVENT = re.compile(r"^https://keen\.events/en/tbilisi/event/(\d+-[a-z0-9-]+)/?$")


def keen_urls(sitemap: str) -> list[str]:
    """The English event pages of the Tbilisi sitemap, once each."""
    seen: dict[str, None] = {}
    for loc in sitemap_locs(sitemap):
        if _KEEN_EVENT.match(loc.split("?")[0]):
            seen.setdefault(loc.split("?")[0].rstrip("/") + "/", None)
    return list(seen)


def keen_event(page: str, url: str) -> SourceEvent | None:
    match = _KEEN_EVENT.match(url.split("?")[0])
    item = page_event(page)
    if not match or not item:
        return None
    return parse_schema_event(item, source=KEEN, source_id=match.group(1), url=url.split("?")[0].rstrip("/") + "/")


# --- happeningnext.com --------------------------------------------------------------------------

HAPPENINGNEXT = "happeningnext.com"
HAPPENINGNEXT_URL = "https://happeningnext.com/tbilisi"
_HN_ID = re.compile(r"-(eid[0-9a-z]+)$")


def happeningnext_urls(list_page: str) -> list[str]:
    """The event pages the Tbilisi list page embeds (its list has dates only; the pages have times)."""
    urls = (text(i.get("url")) for i in json_ld_items(list_page) if is_schema_event(i))
    return list(dict.fromkeys(u for u in urls if u and _HN_ID.search(urlparse(u).path)))


def happeningnext_event(page: str, url: str) -> SourceEvent | None:
    """The page's event, if it gives a clock time."""
    match = _HN_ID.search(urlparse(url.split("?")[0]).path)
    item = page_event(page)
    if not match or not item:
        return None
    return parse_schema_event(item, source=HAPPENINGNEXT, source_id=match.group(1), url=url.split("?")[0], allow_all_day=False)
