"""Cinema screenings: FOMO Cinema (fomocinema.ge) and Cavea (cavea.ge).

Both sites publish schema.org screening events as JSON-LD in their own pages, so these parsers
only read that: one `SourceEvent` per screening (session), the film page as the event URL. A
film's screenings across several days and halls therefore become one card on the site, with the
next showing as its start (see `rowsToEvents`). Spiders in `spiders/` only fetch.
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
    iso,
    json_ld_items,
    num,
    offers_of,
    schema_status,
    text,
    to_tbilisi,
)
from .models import Geo, LocalizedText, SourceEvent

FOMO_SOURCE = "fomocinema.ge"
FOMO_ORIGIN = "https://fomocinema.ge"
CAVEA_SOURCE = "cavea.ge"
CAVEA_ORIGIN = "https://cavea.ge"

#: Both sites' own category is "film"; CATEGORY_MAP in store.py maps it to ours.
CATEGORY = "film"

_GEORGIAN = re.compile("[Ⴀ-ჿ]")
_FOMO_SUFFIX = re.compile(r"\s*\|\s*FOMO Cinema(?:\s+Tbilisi)?\s*$", re.IGNORECASE)
_FILM_LINK_RE = re.compile(r'href="(/films/[^"#?]+/?)(?:[?#][^"]*)?"')
_MOVIE_LINK_RE = re.compile(r'href="(/movie/[^"#?/]+)(?:[?#][^"]*)?"')


def _geo(node: Any) -> Geo | None:
    geo = node.get("geo") if isinstance(node, dict) else None
    if not isinstance(geo, dict):
        return None
    lat, lng = num(geo.get("latitude")), num(geo.get("longitude"))
    return Geo(lat, lng) if lat is not None and lng is not None else None


def _address(node: Any) -> str | None:
    address = node.get("address") if isinstance(node, dict) else None
    if not isinstance(address, dict):
        return text(address)
    return ", ".join(p for p in (text(address.get("streetAddress")), text(address.get("addressLocality"))) if p) or None


def _description(value: Any) -> LocalizedText | None:
    d = clean_description(value)
    if not d:
        return None
    return {"ka" if _GEORGIAN.search(d) else "en": d}


def _price(offers: list[dict[str, Any]]) -> float | None:
    prices = [p for o in offers if (p := num(o.get("price"))) is not None]
    return min(prices) if prices else None


def _organizer(item: dict[str, Any]) -> str | None:
    org = item.get("organizer")
    return text(org.get("name")) if isinstance(org, dict) else text(org)


def film_links(page: str, origin: str, pattern: re.Pattern[str]) -> list[str]:
    """Absolute film page URLs linked from a page, in order, without repeats."""
    seen: dict[str, None] = {}
    for m in pattern.finditer(page):
        seen.setdefault(origin + m.group(1), None)
    return list(seen)


def fomo_film_links(page: str) -> list[str]:
    return film_links(page, FOMO_ORIGIN, _FILM_LINK_RE)


def cavea_movie_links(page: str) -> list[str]:
    return film_links(page, CAVEA_ORIGIN, _MOVIE_LINK_RE)


def parse_fomo_page(page: str) -> list[SourceEvent]:
    """Screenings on the home page or a film page of fomocinema.ge."""
    items = json_ld_items(page)
    # The cinema itself (with coordinates) sits beside the screenings on the home page.
    halls = {text(i.get("name")): i for i in items if "MovieTheater" in as_list(i.get("@type"))}
    records: dict[str, SourceEvent] = {}
    for item in filter(is_schema_event, items):
        start = to_tbilisi(item.get("startDate"))
        url = text(item.get("url"))
        work = item.get("workPresented") if isinstance(item.get("workPresented"), dict) else {}
        title = text(work.get("name")) or _FOMO_SUFFIX.sub("", text(item.get("name")) or "")
        if not start or not url or not title or not url.startswith(FOMO_ORIGIN + "/"):
            continue
        place = item.get("location") if isinstance(item.get("location"), dict) else {}
        venue = text(place.get("name")) or "FOMO Cinema"
        hall = halls.get(venue, {})
        offers = offers_of(item)
        source_id = f"{url.removeprefix(FOMO_ORIGIN).strip('/')}@{iso(start)}"
        end = to_tbilisi(item.get("endDate"))
        records[source_id] = SourceEvent(
            source=FOMO_SOURCE,
            source_id=source_id,
            url=url,
            title={"en": title},
            source_category=CATEGORY,
            start=start,
            end=end if end and end > start else None,
            venue={"en": venue},
            venue_address={"en": a} if (a := _address(place) or _address(hall)) else None,
            geo=_geo(place) or _geo(hall),
            sold_out=all_sold_out(offers),
            status=schema_status(item.get("eventStatus")),
            price_min_gel=_price(offers),
            price_max_gel=None,
            image_url=text(first(item.get("image"))),
            organizer=_organizer(item),
            description=_description(item.get("description")),
        )
    return sorted(records.values(), key=lambda r: r.start)


def parse_cavea_movie(page: str, url: str) -> list[SourceEvent]:
    """Screenings on one movie page of cavea.ge: an `Event` per showing, its hall by `@id`."""
    items = json_ld_items(page)
    by_id = {i["@id"]: i for i in items if isinstance(i.get("@id"), str)}
    movies = [i for i in items if i.get("@type") == "Movie"]
    movie = movies[0] if movies else {}
    en, ka = text(movie.get("name")), text(movie.get("alternateName"))
    title = {k: v for k, v in (("en", en), ("ka", ka)) if v}
    if not title:
        return []
    slug = url.rstrip("/").rsplit("/", 1)[-1]
    records: dict[str, SourceEvent] = {}
    for item in filter(is_schema_event, items):
        start = to_tbilisi(item.get("startDate"))
        if not start:
            continue
        loc = item.get("location") if isinstance(item.get("location"), dict) else {}
        hall = by_id.get(loc.get("@id") or "", loc)
        hall_ka, hall_en = text(hall.get("name")), text(hall.get("alternateName"))
        hall_key = (text(hall.get("@id")) or hall_en or hall_ka or "").rstrip("/").rsplit("/", 1)[-1]
        source_id = f"{slug}@{hall_key}@{iso(start)}"
        offers = offers_of(item)
        end = to_tbilisi(item.get("endDate"))
        records[source_id] = SourceEvent(
            source=CAVEA_SOURCE,
            source_id=source_id,
            url=CAVEA_ORIGIN + "/movie/" + slug,
            title=dict(title),
            source_category=CATEGORY,
            start=start,
            end=end if end and end > start else None,
            venue={k: v for k, v in (("en", hall_en), ("ka", hall_ka)) if v},
            venue_address={"en": a} if (a := _address(hall)) else None,
            geo=_geo(hall),
            sold_out=all_sold_out(offers),
            status=schema_status(item.get("eventStatus")),
            price_min_gel=_price(offers),
            image_url=text(first(item.get("image"))) or text(first(movie.get("image"))),
            organizer=_organizer(item),
            description=_description(movie.get("description")),
        )
    return sorted(records.values(), key=lambda r: (r.start, r.source_id))
