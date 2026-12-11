"""Tbilisi Through the Eyes of an Engineer (ge.engineer-history.com): guided city tours and tastings.

The site has no structured data. Its day pages (`/events/2026-12-12`, one for each day of the next
month) list that day's departures as cards: time, title, tags (a kind of tour and the city),
price and a link with the session's `event_id`. The tour's own page gives the meeting point
("Место сбора:") and a description; both are shared by every departure of the tour. The
robots.txt blocks URLs with a query string, so tour pages are read without the one the cards link to.
Cards for Batumi are left out. Russian only. Spiders in `spiders/` only fetch.
"""

from __future__ import annotations

import html
import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from .common import TBILISI, clean_description
from .models import SourceEvent

SOURCE = "engineer-history.com"
ORIGIN = "https://ge.engineer-history.com"
DAYS_AHEAD = 21

_CARD = re.compile(r'<div class="card lubacard">(.*?)(?=<div class="card lubacard">|</section>|$)', re.DOTALL)
_TIME = re.compile(r'class="lubacard-date">[^<]*?(\d{1,2}):(\d{2})', re.DOTALL)
_TITLE = re.compile(r'<h5 class="lubacard-title">\s*(.*?)\s*<br', re.DOTALL)
_TAG = re.compile(r'class="lubacard-tag" href="/tours/([a-z0-9-]+)"')
_PRICE = re.compile(r'lubacard-price">\s*<span[^>]*>\s*(\d+(?:[.,]\d+)?)\s*₾', re.DOTALL)
_LINK = re.compile(r'href="/tour/([a-z0-9-]+)\?[^"]*?event_id=(\d+)')
_IMAGE = re.compile(r'<img[^>]*class="lubacard-img"[^>]*src="([^"]+)"|<img[^>]*src="([^"]+)"[^>]*class="lubacard-img"')
_MEETING = re.compile(r"Место сбора:\s*</[^>]+>\s*<[^>]+>\s*([^<]+)|Место сбора:\s*\|?\s*([^<|]+)")
_META = re.compile(r'<meta\s+(?:name|property)="(?:og:)?description"\s+content="([^"]*)"')
_NOT_KINDS = {"tbilisi", "batumi"}


@dataclass
class Card:
    day: date
    hour: int
    minute: int
    title: str
    tour: str
    event_id: str
    kinds: list[str]
    city: str | None
    price: float | None
    image: str | None


def day_urls(today: date) -> list[str]:
    return [f"{ORIGIN}/events/{today + timedelta(days=n)}" for n in range(DAYS_AHEAD)]


def tour_url(slug: str) -> str:
    return f"{ORIGIN}/tour/{slug}"


def parse_day(page: str, day: date) -> list[Card]:
    """The Tbilisi departures of a day page."""
    cards = []
    for raw in _CARD.findall(page):
        when, title, link = _TIME.search(raw), _TITLE.search(raw), _LINK.search(raw)
        if not (when and title and link):
            continue
        tags = _TAG.findall(raw)
        if "tbilisi" not in tags:
            continue
        price = _PRICE.search(raw)
        image = _IMAGE.search(raw)
        cards.append(
            Card(
                day=day,
                hour=int(when.group(1)),
                minute=int(when.group(2)),
                title=html.unescape(re.sub(r"\s+", " ", title.group(1))).strip(),
                tour=link.group(1),
                event_id=link.group(2),
                kinds=[t for t in tags if t not in _NOT_KINDS],
                city="tbilisi",
                price=float(price.group(1).replace(",", ".")) if price else None,
                image=(image.group(1) or image.group(2)) if image else None,
            )
        )
    return cards


def parse_tour(page: str) -> tuple[str | None, str | None]:
    """`(meeting point, description)` of a tour page."""
    plain = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "|", re.sub(r"<script.*?</script>|<style.*?</style>", "", page, flags=re.DOTALL)))
    meeting = re.search(r"Место сбора:\s*\|+\s*([^|]+)", plain)
    description = _META.search(page)
    return (
        html.unescape(meeting.group(1)).strip() if meeting else None,
        clean_description(html.unescape(description.group(1))) if description else None,
    )


def to_event(card: Card, meeting: str | None, description: str | None) -> SourceEvent:
    start = datetime(card.day.year, card.day.month, card.day.day, card.hour, card.minute, tzinfo=TBILISI)
    return SourceEvent(
        source=SOURCE,
        source_id=card.event_id,
        url=tour_url(card.tour),
        title={"ru": card.title},
        start=start,
        venue={"ru": meeting or "Место сбора по записи"},
        venue_address={"ru": f"{meeting}, Тбилиси"} if meeting else None,
        sold_out=False,
        source_category=card.kinds[0] if card.kinds else None,
        price_min_gel=card.price,
        image_url=card.image,
        description={"ru": description} if description else None,
    )
