"""My Tbilisi (mytbilisi.ge): a city guide whose `/events` page lists festivals, markets, exhibitions,
the city's Christmas village and some concerts, read from the pages themselves.

`/events` links about 35 event pages; the guide's evergreen entries (Dry Bridge Market, the opera
season) have no `Event` data and are skipped. Each page has one schema.org `Event` as JSON-LD with
dates only: no start time, no price, no coordinates. Such an event is stored as an all-day one (see
`SourceEvent.all_day`): `start` is 05:00 Tbilisi time on the first day, `end` is 23:59 on the last.
A page that does give a time ("2026-12-12T19:00") is stored as an ordinary event. The meta
description is the guide's own text and the `og:image` its picture; both are kept. Spiders in
`spiders/` only fetch.
"""

from __future__ import annotations

import re
from datetime import date, datetime, time
from typing import Any

from .common import clean_description, is_schema_event, json_ld_items, text, to_tbilisi
from .models import SourceEvent
from .tbiliseli import language_of

SOURCE = "mytbilisi.ge"
ORIGIN = "https://mytbilisi.ge"
LIST_URL = ORIGIN + "/events"

_LINK = re.compile(r'href="(/events/[a-z0-9-]+)"')
_EVENT_URL = re.compile(r"^" + re.escape(ORIGIN) + r"/events/([a-z0-9-]+)$")
_TBILISI = re.compile(r"^(?:tbilisi|tiflis|თბილისი|тбилиси)$", re.IGNORECASE)
_DATE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")
_HAS_TIME = re.compile(r"T\d{2}:\d{2}")
_META = r'<meta\s+(?:name|property)="{name}"\s+content="([^"]*)"'
#: Where the site's day begins, and the last minute of a day (see `TbilisiEvent.allDay` in the site).
DAY_STARTS = time(5, 0)
DAY_ENDS = time(23, 59)


def event_urls(list_page: str) -> list[str]:
    """Absolute URLs of the event pages linked from `/events`, once each."""
    seen: dict[str, None] = {}
    for match in _LINK.finditer(list_page):
        seen.setdefault(ORIGIN + match.group(1), None)
    return list(seen)


def _day(value: Any) -> date | None:
    match = _DATE.match(text(value) or "")
    try:
        return date(*(int(g) for g in match.groups())) if match else None
    except ValueError:
        return None


def _meta(page: str, name: str) -> str | None:
    match = re.search(_META.format(name=re.escape(name)), page)
    return text(match.group(1)) if match else None


def parse_event_page(page: str, url: str) -> list[SourceEvent]:
    """The event of one page: none when it has no `Event` data, no venue, is online or not in Tbilisi."""
    match = _EVENT_URL.match(url.split("?")[0].rstrip("/"))
    if not match:
        return []
    slug = match.group(1)
    for item in filter(is_schema_event, json_ld_items(page)):
        if "OnlineEventAttendanceMode" in str(item.get("eventAttendanceMode") or ""):
            continue
        title = text(item.get("name"))
        place = item.get("location") if isinstance(item.get("location"), dict) else {}
        venue = text(place.get("name"))
        address = place.get("address") if isinstance(place.get("address"), dict) else {}
        city = text(address.get("addressLocality"))
        if not (title and venue and city and _TBILISI.match(city.strip())):
            continue
        raw_start, raw_end = text(item.get("startDate")), text(item.get("endDate"))
        all_day = bool(raw_start and _DATE.match(raw_start))
        if all_day:
            first = _day(raw_start)
            last = _day(raw_end) or first
            if not first or not last:
                continue
            start = to_tbilisi(datetime.combine(first, DAY_STARTS).isoformat() + "+04:00")
            end = to_tbilisi(datetime.combine(max(first, last), DAY_ENDS).isoformat() + "+04:00")
        else:
            start = to_tbilisi(raw_start) if raw_start and _HAS_TIME.search(raw_start) else None
            end = to_tbilisi(raw_end)
        if not start:
            continue
        street = text(address.get("streetAddress"))
        description = clean_description(_meta(page, "description") or item.get("description"))
        lang = language_of(title)
        return [
            SourceEvent(
                source=SOURCE,
                source_id=slug,
                url=f"{ORIGIN}/events/{slug}",
                title={lang: title},
                start=start,
                end=end if end and end > start else None,
                all_day=all_day,
                venue={language_of(venue): venue},
                venue_address={"en": ", ".join(p for p in (street, city) if p)},
                sold_out=False,
                image_url=_meta(page, "og:image"),
                description={lang: description} if description else None,
            )
        ]
    return []
