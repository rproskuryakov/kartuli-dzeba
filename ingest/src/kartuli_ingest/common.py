"""Helpers shared by the source parsers."""

from __future__ import annotations

import html
import json
import re
from collections.abc import Iterable
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from typing import Any

from .models import EventStatus, LocalizedText, SourceEvent

#: Tbilisi is UTC+4 all year: Georgia has no daylight saving time.
TBILISI = timezone(timedelta(hours=4), "Asia/Tbilisi")


def text(value: Any) -> str | None:
    """A non-empty, stripped string, or None."""
    if isinstance(value, str) and value.strip():
        return value.strip()
    return None


def num(value: Any) -> float | None:
    """A finite number from a number or a numeric string (schema.org prices are often strings)."""
    if isinstance(value, bool):
        return None
    if isinstance(value, str):
        try:
            value = float(value.strip())
        except ValueError:
            return None
    if isinstance(value, (int, float)) and value == value and abs(value) != float("inf"):
        return float(value)
    return None


def to_tbilisi(value: Any) -> datetime | None:
    """`2026-12-08T18:00:00Z` → 2026-12-08 22:00+04:00, to the second.

    A time without a zone is taken as UTC, which is what the sources send. None if it is not a date.
    """
    s = text(value)
    if not s:
        return None
    try:
        parsed = datetime.fromisoformat(s)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(TBILISI).replace(microsecond=0)


def iso(moment: datetime) -> str:
    """`2026-12-08T22:00:00+04:00`: the form used in source ids, so they stay stable between crawls."""
    return moment.astimezone(TBILISI).replace(microsecond=0).isoformat()


def tbilisi_now() -> datetime:
    return datetime.now(TBILISI)


_STATUS: dict[str, EventStatus] = {
    "EventScheduled": "scheduled",
    "EventCancelled": "cancelled",
    "EventPostponed": "postponed",
    "EventRescheduled": "rescheduled",
    "EventMovedOnline": "scheduled",
}


def schema_status(value: Any) -> EventStatus:
    """A schema.org `eventStatus` URL or name; anything unknown or missing counts as scheduled."""
    raw = text(value) or ""
    return _STATUS.get(re.sub(r"^https?://schema\.org/", "", raw), "scheduled")


def as_list(value: Any) -> list[Any]:
    return value if isinstance(value, list) else [value]


def first(value: Any) -> Any:
    """The first item of a list (schema.org `image` can be one URL or several), or the value itself."""
    if isinstance(value, list):
        return value[0] if value else None
    return value


_JSON_LD_RE = re.compile(
    r"""<script[^>]*type=["']application/ld\+json["'][^>]*>(.*?)</script>""", re.IGNORECASE | re.DOTALL
)


def json_ld_items(page: str) -> list[dict[str, Any]]:
    """Every `<script type="application/ld+json">` item on a page, with `@graph` and arrays flattened."""
    items: list[dict[str, Any]] = []
    for match in _JSON_LD_RE.finditer(page):
        try:
            parsed = json.loads(match.group(1))
        except json.JSONDecodeError:
            continue
        queue = list(as_list(parsed))
        while queue:
            item = queue.pop(0)
            if not isinstance(item, dict):
                continue
            if isinstance(item.get("@graph"), list):
                queue.extend(item["@graph"])
            else:
                items.append(item)
    return items


def is_schema_event(item: dict[str, Any]) -> bool:
    """True for schema.org `Event` and its subtypes (`MusicEvent`, `TheaterEvent`, …)."""
    return any(isinstance(t, str) and t.endswith("Event") for t in as_list(item.get("@type")))


def offers_of(item: dict[str, Any]) -> list[dict[str, Any]]:
    return [o for o in as_list(item.get("offers")) if isinstance(o, dict)]


def all_sold_out(offers: list[dict[str, Any]]) -> bool:
    """Sold out only when there are offers and every one of them is."""
    return bool(offers) and all(str(o.get("availability") or "").endswith("SoldOut") for o in offers)


def _merge_text(first_seen: LocalizedText, other: LocalizedText) -> LocalizedText:
    return {**other, **first_seen}


def merge_languages(records: Iterable[SourceEvent]) -> list[SourceEvent]:
    """Joins records of the same session from different language pages; the first one seen wins on conflicts."""
    by_id: dict[tuple[str, str], SourceEvent] = {}
    for r in records:
        key = (r.source, r.source_id)
        seen = by_id.get(key)
        if seen is None:
            by_id[key] = replace(
                r,
                title=dict(r.title),
                venue=dict(r.venue),
                venue_address=dict(r.venue_address) if r.venue_address else None,
            )
            continue
        seen.title = _merge_text(seen.title, r.title)
        seen.venue = _merge_text(seen.venue, r.venue)
        if r.venue_address:
            seen.venue_address = _merge_text(seen.venue_address or {}, r.venue_address)
        for name in ("end", "price_min_gel", "price_max_gel", "image_url", "geo", "source_category"):
            if getattr(seen, name) is None:
                setattr(seen, name, getattr(r, name))
    return list(by_id.values())


_LOC_RE = re.compile(r"<loc>(.*?)</loc>", re.DOTALL)


def sitemap_locs(xml: str) -> list[str]:
    """The `<loc>` URLs of a sitemap or sitemap index, entities decoded."""
    return [html.unescape(m.group(1).strip()) for m in _LOC_RE.finditer(xml)]
