"""The record every source adapter returns (see "Adapter contract" in docs/system-design.md).

The merge and store steps work only with this shape, so they never need to know which site an
event came from.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Literal

Lang = Literal["en", "ka", "ru"]
EventStatus = Literal["scheduled", "cancelled", "postponed", "rescheduled"]

#: Text in up to three languages, keyed by "en", "ka" and "ru".
LocalizedText = dict[str, str]


@dataclass(frozen=True)
class Geo:
    lat: float
    lng: float


@dataclass
class SourceEvent:
    #: The site the record came from, such as "biletebi.ge".
    source: str
    #: Unique within the source and stable between crawls. One record per session (showtime).
    source_id: str
    #: The event page, in English when the source has one.
    url: str
    title: LocalizedText
    #: Timezone-aware, in Tbilisi time (UTC+4).
    start: datetime
    #: The venue name exactly as the source writes it; matching it to our venue list happens later.
    venue: LocalizedText
    sold_out: bool
    status: EventStatus = "scheduled"
    #: The source's own category slug, such as "concerts"; the store maps it to ours.
    source_category: str | None = None
    #: Left out when the source gives no end, or gives the start again.
    end: datetime | None = None
    #: Dates only, no clock time (a festival or market). Then `start` is 05:00 Tbilisi time on the first
    #: day, where the site's day begins, and `end` is 23:59 on the last day.
    all_day: bool = False
    #: The venue's street address, when the source gives one; it tells Tbilisi from other cities.
    venue_address: LocalizedText | None = None
    geo: Geo | None = None
    price_min_gel: float | None = None
    price_max_gel: float | None = None
    image_url: str | None = None
    #: The organizer's name as the source shows it (biletebi.ge only; tkt.ge gives none).
    organizer: str | None = None
    #: Plain text, one language per key, as the source writes it. Cleaned by `clean_description`.
    description: LocalizedText | None = None
