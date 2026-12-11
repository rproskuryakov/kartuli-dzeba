"""biletebi.ge page parsing. The spider (spiders/biletebi.py) does the fetching.

Discovery: the sitemap index at /sitemaps/sitemaps.xml links one sitemap per category
(concerts.xml, theatres.xml, …), each listing every event page in Georgian (/concerts/<slug>)
and English (/en/concerts/<slug>).

Event data: the site is a Next.js app, and each event page streams its data to the browser as
React Server Components payload in `self.__next_f.push([1, "…"])` scripts. Two copies of the
event sit in that payload:

- `eventData`, the app's own props: every session with its start, price range and sold-out
  flag. This is the primary source.
- a schema.org `Event` (JSON-LD) for search engines. It is missing on some pages and keeps only
  the first session's start, so it is the fallback.

Times on the site are UTC and are converted to Tbilisi time (UTC+4) here.
"""

from __future__ import annotations

import html
import json
import re
from dataclasses import dataclass
from datetime import datetime
from typing import Any
from urllib.parse import urlsplit

from .common import (
    clean_description,
    all_sold_out,
    as_list,
    first,
    geo_from_maps_url,
    iso,
    num,
    offers_of,
    schema_status,
    sitemap_locs,
    text,
    to_tbilisi,
)
from .models import EventStatus, Geo, SourceEvent

SOURCE = "biletebi.ge"
ORIGIN = "https://biletebi.ge"
SITEMAP_INDEX_URL = f"{ORIGIN}/sitemaps/sitemaps.xml"

#: Category sitemaps crawled by default. Transport, railway, cinema, fitness and the like are left out.
DEFAULT_CATEGORY_SITEMAPS = ("concerts", "theatres", "circus", "sport", "sabavshvo")

# ---------------------------------------------------------------------------------------------
# Sitemaps


@dataclass(frozen=True)
class EventPageRef:
    url: str
    lang: str  # "en" or "ka"
    category: str
    slug: str


def event_page_ref(url: str) -> EventPageRef | None:
    """Splits an event page URL into language, category and slug; None for any other URL."""
    try:
        parts_url = urlsplit(url)
    except ValueError:
        return None
    if parts_url.hostname != "biletebi.ge":
        return None
    parts = [p for p in parts_url.path.split("/") if p]
    lang = "ka"
    if parts and parts[0] == "en":
        lang = "en"
        parts.pop(0)
    if len(parts) != 2:
        return None
    category, slug = parts
    return EventPageRef(url=f"{ORIGIN}{parts_url.path}", lang=lang, category=category, slug=slug)


def parse_event_sitemap(xml: str) -> list[EventPageRef]:
    """The event pages in a category sitemap. Category index pages such as /en/concerts are skipped."""
    return [ref for loc in sitemap_locs(xml) if (ref := event_page_ref(loc))]


# ---------------------------------------------------------------------------------------------
# React Server Components payload

_PUSH_RE = re.compile(r"self\.__next_f\.push\((\[.*?\])\)</script>", re.DOTALL)
_HEX_RE = re.compile(r"[0-9a-f]+")
_TEXT_HEADER_RE = re.compile(r"T([0-9a-f]+)")


def decode_flight(page: str) -> str:
    """Joins the string chunks that the page pushes into `self.__next_f`."""
    out: list[str] = []
    for m in _PUSH_RE.finditer(page):
        try:
            chunk = json.loads(m.group(1))
        except json.JSONDecodeError:
            continue
        if isinstance(chunk, list) and len(chunk) > 1 and chunk[0] == 1 and isinstance(chunk[1], str):
            out.append(chunk[1])
    return "".join(out)


def flight_rows(flight: str) -> dict[str, str]:
    """Splits the payload into rows by id.

    A row is either `<id>:<json>\\n`, or a text row `<id>:T<hex byte length>,<text>` with no
    terminator, whose length counts UTF-8 bytes. That is why this works on bytes: Georgian
    letters take three bytes each.
    """
    data = flight.encode("utf-8", "surrogatepass")
    rows: dict[str, str] = {}
    pos = 0

    def decode(b: bytes) -> str:
        return b.decode("utf-8", "replace")

    while pos < len(data):
        colon = data.find(b":", pos)
        if colon < 0:
            break
        row_id = decode(data[pos:colon])
        if not _HEX_RE.fullmatch(row_id):
            # Not at a row start (a stray newline, say): skip to the next line.
            nxt = data.find(b"\n", pos)
            if nxt < 0:
                break
            pos = nxt + 1
            continue
        comma = data.find(b",", colon)
        header = decode(data[colon + 1 : comma]) if comma > 0 else ""
        is_text = _TEXT_HEADER_RE.fullmatch(header)
        if is_text:
            start = comma + 1
            end = start + int(is_text.group(1), 16)
            rows[row_id] = decode(data[start:end])
            pos = end
        else:
            end = data.find(b"\n", colon)
            if end < 0:
                end = len(data)
            rows[row_id] = decode(data[colon + 1 : end])
            pos = end + 1
    return rows


def object_after(source: str, key: str) -> Any:
    """The JSON object that follows `key` in `source`, found by matching braces outside strings."""
    at = source.find(key)
    if at < 0:
        return None
    start = source.find("{", at + len(key))
    if start < 0:
        return None
    depth = 0
    in_string = False
    escaped = False
    for i in range(start, len(source)):
        ch = source[i]
        if in_string:
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == '"':
                in_string = False
        elif ch == '"':
            in_string = True
        elif ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                try:
                    return json.loads(source[start : i + 1])
                except json.JSONDecodeError:
                    return None
    return None


_UNDEFINED = object()
_REF_RE = re.compile(r"\$([0-9a-f]+)")


def resolve_refs(value: Any, rows: dict[str, str]) -> Any:
    """Resolves RSC string encodings: `$49` points to text row 49, `$$…` is a literal string
    that starts with `$`, and `$undefined` is a missing value (its key is dropped)."""
    if isinstance(value, str):
        if value.startswith("$$"):
            return value[1:]
        if value == "$undefined":
            return _UNDEFINED
        ref = _REF_RE.fullmatch(value)
        return rows.get(ref.group(1), value) if ref else value
    if isinstance(value, list):
        return [None if (v := resolve_refs(x, rows)) is _UNDEFINED else v for x in value]
    if isinstance(value, dict):
        return {k: v for k, x in value.items() if (v := resolve_refs(x, rows)) is not _UNDEFINED}
    return value


# ---------------------------------------------------------------------------------------------
# Reading the two copies of the event


@dataclass
class _Session:
    start: datetime
    price_min: float | None
    price_max: float | None
    sold_out: bool


@dataclass
class _PageEvent:
    """What one page says about its event, in that page's language."""

    title: str
    status: EventStatus
    sessions: list[_Session]
    venue: str | None = None
    category: str | None = None
    image_url: str | None = None
    description: str | None = None
    end: datetime | None = None
    geo: Geo | None = None
    organizer: str | None = None
    #: Tickets are not on sale yet. The site then reports a minimum price of 0.
    sale_not_started: bool = False


_INLINE_LD_RE = re.compile(r'"id":"event-jsonld"[^{]*"dangerouslySetInnerHTML":\{"__html":("(?:[^"\\]|\\.)*")')
_SCRIPT_LD_RE = re.compile(r'<script[^>]*type="application/ld\+json"[^>]*>(.*?)</script>', re.DOTALL)


_ORGANIZER_RE = re.compile(r'data-testid="organizer"[^>]*>([^<]*)<')


def find_organizer(page: str) -> str | None:
    """The organizer's name from the page's visible "Organizer:" line. The JSON-LD one is an
    internal slug ("org-basti-bubu"), so it is not used."""
    m = _ORGANIZER_RE.search(page)
    return text(" ".join(html.unescape(m.group(1)).split())) if m else None


def find_json_ld_event(page: str, rows: dict[str, str], flight: str) -> dict[str, Any] | None:
    """The schema.org Event: from the RSC payload, or from a plain script tag if the site switches."""
    candidates: list[str] = []
    inline = _INLINE_LD_RE.search(flight)
    if inline:
        try:
            resolved = resolve_refs(json.loads(inline.group(1)), rows)
            if isinstance(resolved, str):
                candidates.append(resolved)
        except json.JSONDecodeError:
            pass  # Fall through to the other places.
    candidates.extend(m.group(1) for m in _SCRIPT_LD_RE.finditer(page))
    candidates.extend(t for t in rows.values() if '"@type":"Event"' in t)
    for candidate in candidates:
        try:
            parsed = json.loads(candidate)
        except json.JSONDecodeError:
            continue
        for item in as_list(parsed):
            if isinstance(item, dict) and item.get("@type") == "Event":
                return item
    return None


def _from_event_data(data: dict[str, Any], ld: dict[str, Any] | None) -> _PageEvent | None:
    title = text(data.get("title"))
    raw_sessions = [s for s in as_list(data.get("events")) if isinstance(s, dict)]
    if not title or not raw_sessions:
        return None

    # A session is one entry per ticket type, so two entries can share a start (standing and
    # seated, say). Group them by start.
    by_start: dict[datetime, _Session] = {}
    for s in raw_sessions:
        start = to_tbilisi(s.get("startsAt"))
        if not start:
            continue
        low = num(s.get("minPrice"))
        high = num(s.get("maxPrice"))
        if high is None:
            high = low
        is_sold_out = s.get("isSoldOut") is True
        seen = by_start.get(start)
        if seen is None:
            by_start[start] = _Session(start, low, high, is_sold_out)
            continue
        if low is not None:
            seen.price_min = low if seen.price_min is None else min(seen.price_min, low)
        if high is not None:
            seen.price_max = high if seen.price_max is None else max(seen.price_max, high)
        seen.sold_out = seen.sold_out and is_sold_out
    sessions = sorted(by_start.values(), key=lambda s: s.start)
    if not sessions:
        return None

    end = to_tbilisi(data.get("endsAt"))
    return _PageEvent(
        title=title,
        venue=text(data.get("locationTitle")),
        category=text(data.get("mainCategorySlug")),
        image_url=text(data.get("coverUrl")),
        # The JSON-LD text is plain; `content` is the page's own HTML and the fallback.
        description=clean_description((ld or {}).get("description")) or clean_description(data.get("content")),
        geo=geo_from_maps_url(data.get("locationExternalUrl")),
        sale_not_started=data.get("saleIsNotStarted") is True,
        # Only a single-session event's end belongs to that session.
        end=end if len(sessions) == 1 and end and end > sessions[0].start else None,
        status=schema_status((ld or {}).get("eventStatus")),
        sessions=sessions,
    )


def _from_json_ld(ld: dict[str, Any]) -> _PageEvent | None:
    title = text(ld.get("name"))
    start = to_tbilisi(ld.get("startDate"))
    if not title or not start:
        return None
    offers = offers_of(ld)
    prices = [p for o in offers if (p := num(o.get("price"))) is not None]
    location = ld.get("location")
    end = to_tbilisi(ld.get("endDate"))
    return _PageEvent(
        title=title,
        venue=text(location.get("name")) if isinstance(location, dict) else text(location),
        image_url=text(first(ld.get("image"))),
        description=clean_description(ld.get("description")),
        end=end if end and end > start else None,
        status=schema_status(ld.get("eventStatus")),
        sessions=[
            _Session(
                start=start,
                price_min=min(prices) if prices else None,
                price_max=max(prices) if prices else None,
                sold_out=all_sold_out(offers),
            )
        ],
    )


def parse_event_page(page: str, url: str) -> list[SourceEvent]:
    """Parses one event page into one record per session, in the page's own language.

    An event that the page does not describe gives an empty list. Pass the Georgian and English
    pages of the same event through `merge_languages` to get one record with both titles.
    """
    ref = event_page_ref(url)
    if not ref:
        return []
    flight = decode_flight(page)
    rows = flight_rows(flight)
    ld = find_json_ld_event(page, rows, flight)
    data = resolve_refs(object_after(flight, '"eventData":'), rows)
    event = (_from_event_data(data, ld) if isinstance(data, dict) else None) or (_from_json_ld(ld) if ld else None)
    if not event:
        return []
    event.organizer = find_organizer(page)
    if isinstance(data, dict) and data.get("saleIsNotStarted") is True:
        event.sale_not_started = True

    def price(value: float | None, session: _Session) -> float | None:
        # biletebi reports 0 for an event with nothing on sale (sold out, or sales not open yet),
        # which is not the same as free. A free event with tickets available keeps its 0.
        return None if value == 0 and (session.sold_out or event.sale_not_started) else value

    canonical = f"{ORIGIN}/en/{ref.category}/{ref.slug}"
    return [
        SourceEvent(
            source=SOURCE,
            # The slug is the same in both languages, so the two pages' records share this id.
            source_id=f"{ref.category}/{ref.slug}@{iso(s.start)}",
            url=canonical,
            title={ref.lang: event.title},
            source_category=event.category or ref.category,
            start=s.start,
            end=event.end,
            venue={ref.lang: event.venue} if event.venue else {},
            sold_out=s.sold_out,
            status=event.status,
            price_min_gel=price(s.price_min, s),
            price_max_gel=price(s.price_max, s),
            image_url=event.image_url,
            geo=event.geo,
            organizer=event.organizer,
            description={ref.lang: event.description} if event.description else None,
        )
        for s in event.sessions
    ]
