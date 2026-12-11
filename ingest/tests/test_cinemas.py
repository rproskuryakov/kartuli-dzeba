"""FOMO Cinema and Cavea parsing, on synthetic pages shaped like the sites' JSON-LD."""

import json

from kartuli_ingest.cinemas import (
    cavea_movie_links,
    fomo_film_links,
    parse_cavea_movie,
    parse_fomo_page,
)
from kartuli_ingest.common import iso
from kartuli_ingest.store import categories_for


def page(*blocks: object, extra: str = "") -> str:
    scripts = "".join(f'<script type="application/ld+json">{json.dumps(b, ensure_ascii=False)}</script>' for b in blocks)
    return f"<html><head>{scripts}</head><body>{extra}</body></html>"


FOMO_HALL = {
    "@type": "MovieTheater",
    "name": "FOMO Cinema",
    "address": {"streetAddress": "3A Vekua Street", "addressLocality": "Tbilisi"},
    "geo": {"latitude": "41.6977", "longitude": "44.8044"},
}


def fomo_screening(start: str, slug: str = "sicario-2015", **over: object) -> dict:
    return {
        "@type": "ScreeningEvent",
        "name": "SICARIO | Denis Villeneuve Week | FOMO Cinema Tbilisi",
        "startDate": start,
        "url": f"https://fomocinema.ge/films/{slug}/",
        "workPresented": {"@type": "Movie", "name": "SICARIO"},
        "location": {"@type": "MovieTheater", "name": "FOMO Cinema"},
        "organizer": {"@type": "Organization", "name": "FOMO Cinema"},
        "offers": {"@type": "Offer", "price": "15", "availability": "https://schema.org/InStock"},
        **over,
    }


def test_fomo_screenings_become_records_with_the_halls_coordinates():
    html = page(FOMO_HALL, fomo_screening("2026-12-11T18:30:00+04:00"), fomo_screening("2026-12-12T18:30:00+04:00"))
    first, second = parse_fomo_page(html)
    assert first.source == "fomocinema.ge"
    assert first.source_id == "films/sicario-2015@2026-12-11T18:30:00+04:00"
    assert first.url == "https://fomocinema.ge/films/sicario-2015/"
    assert first.title == {"en": "SICARIO"}
    assert iso(first.start) == "2026-12-11T18:30:00+04:00"
    assert first.venue == {"en": "FOMO Cinema"}
    assert (first.geo.lat, first.geo.lng) == (41.6977, 44.8044)
    assert first.price_min_gel == 15
    assert first.organizer == "FOMO Cinema"
    assert first.source_category == "film"
    assert second.source_id != first.source_id


def test_fomo_repeats_and_foreign_urls_are_dropped():
    same = fomo_screening("2026-12-11T18:30:00+04:00")
    foreign = fomo_screening("2026-12-11T20:00:00+04:00", url="https://example.com/x")
    assert len(parse_fomo_page(page(same, same, foreign))) == 1


def test_fomo_links_to_film_pages():
    html = '<a href="/films/a-1/">A</a><a href="/films/a-1/">again</a><a href="/films/b-2">B</a><a href="/about">x</a>'
    assert fomo_film_links(html) == ["https://fomocinema.ge/films/a-1/", "https://fomocinema.ge/films/b-2"]


CAVEA_URL = "https://cavea.ge/movie/dune-part-two-02"


def cavea_graph(*events: dict) -> dict:
    return {
        "@context": "https://schema.org",
        "@graph": [
            {"@type": "Movie", "@id": CAVEA_URL, "name": "Dune: Part Two", "alternateName": "დიუნი: ნაწილი ორი",
             "description": "Paul Atreides unites with the Fremen."},
            {"@type": "MovieTheater", "@id": "https://cavea.ge/cinema/cavea-east-point", "name": "კავეა ისთ ფოინთი",
             "alternateName": "Cavea East Point", "address": {"streetAddress": "2 Tvalchrelidze St", "addressLocality": "Tbilisi"},
             "geo": {"latitude": 41.6938, "longitude": 44.8858}},
            {"@type": "MovieTheater", "@id": "https://cavea.ge/cinema/cavea-grand-mall-batumi", "name": "Cavea Batumi",
             "alternateName": "Cavea Batumi", "geo": {"latitude": 41.62, "longitude": 41.6}},
            *events,
        ],
    }


def cavea_event(start: str, hall: str, price: str = "20.00", availability: str = "InStock") -> dict:
    return {
        "@type": "Event", "name": "x", "startDate": start, "endDate": "2026-12-12T00:46:00+04:00",
        "url": CAVEA_URL, "location": {"@id": f"https://cavea.ge/cinema/{hall}"},
        "organizer": {"@type": "Organization", "name": "Cavea Cinemas"},
        "offers": {"@type": "Offer", "price": price, "availability": f"https://schema.org/{availability}"},
    }


def test_cavea_event_per_showing_with_the_hall_resolved_by_id():
    html = page(cavea_graph(
        cavea_event("2026-12-11T22:00:00+04:00", "cavea-east-point"),
        cavea_event("2026-12-11T19:00:00+04:00", "cavea-east-point", availability="SoldOut"),
        cavea_event("2026-12-11T20:00:00+04:00", "cavea-grand-mall-batumi"),
    ))
    records = parse_cavea_movie(html, CAVEA_URL)
    assert [iso(r.start) for r in records] == [
        "2026-12-11T19:00:00+04:00", "2026-12-11T20:00:00+04:00", "2026-12-11T22:00:00+04:00",
    ]
    r = records[2]
    assert r.source == "cavea.ge"
    assert r.source_id == "dune-part-two-02@cavea-east-point@2026-12-11T22:00:00+04:00"
    assert r.url == CAVEA_URL
    assert r.title == {"en": "Dune: Part Two", "ka": "დიუნი: ნაწილი ორი"}
    assert r.venue == {"en": "Cavea East Point", "ka": "კავეა ისთ ფოინთი"}
    assert (r.geo.lat, r.geo.lng) == (41.6938, 44.8858)
    assert r.price_min_gel == 20 and r.organizer == "Cavea Cinemas"
    assert r.description == {"en": "Paul Atreides unites with the Fremen."}
    assert records[0].sold_out is True and r.sold_out is False
    # Other cities are kept here; the pipeline's place check drops them by their coordinates.
    assert records[1].geo.lng == 41.6


def test_cavea_page_without_a_movie_gives_nothing():
    assert parse_cavea_movie(page({"@type": "Organization"}), CAVEA_URL) == []


def test_cavea_links_only_movie_pages():
    html = '<a href="/movie/a">A</a><a href="/movie/a">A</a><a href="/movie/b?x=1">B</a><a href="/movies">m</a><a href="/cinema/c">c</a>'
    assert cavea_movie_links(html) == ["https://cavea.ge/movie/a", "https://cavea.ge/movie/b"]


def test_cinema_sources_map_to_the_film_category():
    assert categories_for("cavea.ge", "film") == ["film"]
    assert categories_for("fomocinema.ge", "film") == ["film"]
