"""biletebi.ge parsing, on synthetic pages in the shape the site serves: React Server Components
rows pushed into `self.__next_f`, with text rows whose length is a hex count of UTF-8 bytes."""

import json

from kartuli_ingest.biletebi import (
    EventPageRef,
    decode_flight,
    flight_rows,
    parse_event_page,
    parse_event_sitemap,
)
from kartuli_ingest.common import geo_from_maps_url, iso, merge_languages, to_tbilisi


def text_row(row_id: str, text: str) -> str:
    return f"{row_id}:T{len(text.encode()):x},{text}"


def json_row(row_id: str, value: object) -> str:
    return f"{row_id}:{json.dumps(value, ensure_ascii=False, separators=(',', ':'))}\n"


def page(flight: str) -> str:
    """Wraps a payload in a page, split across two pushes as the real pages are."""
    mid = len(flight) // 2

    def push(chunk: object) -> str:
        return f"<script>self.__next_f.push({json.dumps(chunk)})</script>"

    return f"<!DOCTYPE html><html><body>{push([0])}{push([1, flight[:mid]])}{push([1, flight[mid:]])}</body></html>"


JSON_LD = {
    "@context": "https://schema.org",
    "@type": "Event",
    "name": "Jeans Generation 14+",
    "startDate": "2026-12-15T15:00:00.000Z",
    "endDate": "2026-12-15T15:00:00.000Z",
    "eventStatus": "https://schema.org/EventScheduled",
    "location": {"@type": "Place", "name": "Liberty Theatre"},
    "offers": [
        {"@type": "Offer", "price": "24.99", "priceCurrency": "GEL", "availability": "https://schema.org/SoldOut"},
        {"@type": "Offer", "price": "39.99", "priceCurrency": "GEL", "availability": "https://schema.org/SoldOut"},
    ],
    "image": "https://static.biletebi.ge/cover.webp",
}


def json_ld_row(row_id: str) -> str:
    return json_row(
        row_id,
        ["$", "$L48", None, {"id": "event-jsonld", "type": "application/ld+json", "dangerouslySetInnerHTML": {"__html": "$49"}}],
    )


def event_data(title: str, location: str) -> dict:
    return {
        "id": "00000000-0000-0000-0000-000000000001",
        "slug": "jinsebis-taoba-14",
        "title": title,
        "mainCategorySlug": "theatres",
        "locationTitle": location,
        "coverUrl": "https://static.biletebi.ge/cover.webp",
        "startsAt": "2026-12-15T15:00:00Z",
        "endsAt": "2026-12-29T15:00:00Z",
        "minPrice": 0,
        "description": "$undefined",
        "events": [
            # Two ticket types for the same show: one session.
            {"id": "a", "startsAt": "2026-12-15T15:00:00Z", "minPrice": 24.99, "maxPrice": 24.99, "isSoldOut": True},
            {"id": "b", "startsAt": "2026-12-15T15:00:00Z", "minPrice": 39.99, "maxPrice": 39.99, "isSoldOut": False},
            {"id": "c", "startsAt": "2026-12-29T15:00:00Z", "minPrice": 24.99, "maxPrice": 39.99, "isSoldOut": True},
        ],
    }


EN_URL = "https://biletebi.ge/en/theatres/jinsebis-taoba-14"
KA_URL = "https://biletebi.ge/theatres/jinsebis-taoba-14"

EN_PAGE = page(
    json_row("0", ["$", "html", None, {}])
    + text_row("49", json.dumps(JSON_LD))
    + json_ld_row("4a")
    + json_row("4b", ["$", "$L4c", None, {"eventData": event_data("Jeans Generation 14+", "Liberty Theatre")}])
)

# The Georgian page keeps its title in a text row and points to it, as long strings are sent.
KA_PAGE = page(
    text_row("4d", "ჯინსების თაობა 14 +")
    + text_row("49", json.dumps({**JSON_LD, "name": "ჯინსების თაობა 14 +"}, ensure_ascii=False))
    + json_ld_row("4a")
    + json_row("4b", ["$", "$L4c", None, {"eventData": event_data("$4d", "თავისუფალი თეატრი")}])
)


def test_text_rows_are_cut_by_utf8_byte_length():
    flight = text_row("1", "ჯინსები") + json_row("2", {"ok": True}) + text_row("3", "abc")
    rows = flight_rows(flight)
    assert rows == {"1": "ჯინსები", "2": '{"ok":true}', "3": "abc"}


def test_pushes_are_joined_and_non_string_pushes_ignored():
    assert decode_flight(page('0:"hello"\n')) == '0:"hello"\n'


def test_times_become_tbilisi_time():
    assert iso(to_tbilisi("2026-12-08T18:00:00Z")) == "2026-12-08T22:00:00+04:00"
    assert iso(to_tbilisi("2026-12-31T22:30:00.000Z")) == "2027-01-01T02:30:00+04:00"
    assert to_tbilisi("not a date") is None


def test_event_data_gives_one_record_per_showtime():
    records = parse_event_page(EN_PAGE, EN_URL)
    assert len(records) == 2
    first, second = records
    assert first.source == "biletebi.ge"
    assert first.source_id == "theatres/jinsebis-taoba-14@2026-12-15T19:00:00+04:00"
    assert first.url == EN_URL
    assert first.title == {"en": "Jeans Generation 14+"}
    assert first.source_category == "theatres"
    assert iso(first.start) == "2026-12-15T19:00:00+04:00"
    assert first.venue == {"en": "Liberty Theatre"}
    assert (first.price_min_gel, first.price_max_gel) == (24.99, 39.99)
    # Sold out only when every ticket type is.
    assert first.sold_out is False
    assert first.status == "scheduled"
    assert first.image_url == "https://static.biletebi.ge/cover.webp"
    # The event-level end spans all sessions, so no session gets it.
    assert first.end is None
    assert iso(second.start) == "2026-12-29T19:00:00+04:00"
    assert second.sold_out is True


def test_organizer_comes_from_the_visible_line_not_the_json_ld_slug():
    html_line = '<span>Organizer: <span data-testid="organizer">Basti  &amp; Bubu</span></span>'
    with_org = EN_PAGE.replace("</body>", html_line + "</body>")
    assert {r.organizer for r in parse_event_page(with_org, EN_URL)} == {"Basti & Bubu"}
    assert {r.organizer for r in parse_event_page(EN_PAGE, EN_URL)} == {None}


def test_georgian_and_english_pages_merge():
    merged = merge_languages(parse_event_page(EN_PAGE, EN_URL) + parse_event_page(KA_PAGE, KA_URL))
    assert len(merged) == 2
    assert merged[0].title == {"en": "Jeans Generation 14+", "ka": "ჯინსების თაობა 14 +"}
    assert merged[0].venue == {"en": "Liberty Theatre", "ka": "თავისუფალი თეატრი"}
    assert merged[0].url == EN_URL


def test_falls_back_to_json_ld_without_event_data():
    records = parse_event_page(page(text_row("49", json.dumps(JSON_LD)) + json_ld_row("4a")), EN_URL)
    assert len(records) == 1
    r = records[0]
    assert iso(r.start) == "2026-12-15T19:00:00+04:00"
    assert (r.price_min_gel, r.price_max_gel) == (24.99, 39.99)
    assert r.sold_out is True
    assert r.venue == {"en": "Liberty Theatre"}


def test_reads_json_ld_from_a_plain_script_tag():
    html = f'<script type="application/ld+json">{json.dumps(JSON_LD)}</script>'
    assert parse_event_page(html, EN_URL)[0].title == {"en": "Jeans Generation 14+"}


def test_a_cancelled_event_keeps_its_status():
    cancelled = {**JSON_LD, "eventStatus": "https://schema.org/EventCancelled"}
    html = page(text_row("49", json.dumps(cancelled)) + json_ld_row("4a"))
    assert parse_event_page(html, EN_URL)[0].status == "cancelled"


def test_no_event_or_not_an_event_page_gives_nothing():
    assert parse_event_page("<html></html>", EN_URL) == []
    assert parse_event_page(EN_PAGE, "https://biletebi.ge/en/theatres") == []


def test_sitemaps_list_event_pages_and_skip_category_pages():
    xml = """<?xml version="1.0"?><urlset>
      <url><loc>https://biletebi.ge/concerts</loc></url>
      <url><loc>https://biletebi.ge/en/concerts</loc></url>
      <url><loc>https://biletebi.ge/concerts/taemin</loc><lastmod>2026-12-08</lastmod></url>
      <url><loc>https://biletebi.ge/en/concerts/rock&amp;roll</loc></url>
    </urlset>"""
    assert parse_event_sitemap(xml) == [
        EventPageRef("https://biletebi.ge/concerts/taemin", "ka", "concerts", "taemin"),
        EventPageRef("https://biletebi.ge/en/concerts/rock&roll", "en", "concerts", "rock&roll"),
    ]


MAPS_URL = (
    "https://www.google.com/maps/place/Batumi+Art+%26+Musical+Centre/@41.6603455,41.676739,17z/"
    "data=!3m1!4b1!4m6!3m5!1s0x406787da85ce6589:0xc71d5bf56808a115!8m2!3d41.6603415!4d41.6793139"
    "!16s%2Fg%2F1pp2x70g8?entry=ttu"
)


def test_coordinates_come_from_the_venues_map_link():
    # The place pin wins over the map centre.
    geo = geo_from_maps_url(MAPS_URL)
    assert (geo.lat, geo.lng) == (41.6603415, 41.6793139)
    assert geo_from_maps_url("https://maps.google.com/?q=41.7,44.8").lat == 41.7
    assert geo_from_maps_url("https://www.google.com/maps/@41.69,44.80,15z").lng == 44.80


def test_map_links_without_usable_coordinates_give_nothing():
    for url in (None, "", 5, "https://goo.gl/maps/AbCdEf", "https://www.google.com/maps/place/Opera+House",
                "https://www.google.com/maps/@0,0,3z", "https://www.google.com/maps/@95.0,44.8,3z"):
        assert geo_from_maps_url(url) is None, url


def test_event_page_carries_the_venue_coordinates():
    data = event_data("Opera Lela", "Batumi music centre") | {"locationExternalUrl": MAPS_URL}
    flight = json_row("4b", ["$", "$L4c", None, {"eventData": data}])
    records = parse_event_page(page(flight), EN_URL)
    assert records and all(r.geo and round(r.geo.lat, 2) == 41.66 for r in records)


def test_a_zero_price_means_free_only_when_tickets_are_on_sale():
    def parse(**over):
        data = event_data("Show", "Hall") | over
        for session in data["events"]:
            session.update(minPrice=0, maxPrice=0, isSoldOut=False)
        return parse_event_page(page(json_row("4b", ["$", "$L4c", None, {"eventData": data}])), EN_URL)

    assert {r.price_min_gel for r in parse()} == {0}  # free, on sale
    assert {r.price_min_gel for r in parse(saleIsNotStarted=True)} == {None}
    sold = event_data("Show", "Hall")
    for session in sold["events"]:
        session.update(minPrice=0, maxPrice=0, isSoldOut=True)
    records = parse_event_page(page(json_row("4b", ["$", "$L4c", None, {"eventData": sold}])), EN_URL)
    assert {r.price_min_gel for r in records} == {None}


def test_sales_not_open_yet_with_no_session_list_has_no_price():
    # The real page for such an event has an empty `events` list, so only the JSON-LD describes it.
    data = event_data("Keinemusik", "Mono Hall") | {"events": [], "saleIsNotStarted": True}
    ld = {**JSON_LD, "offers": [{"@type": "Offer", "price": "0", "availability": "https://schema.org/InStock"}]}
    flight = (
        text_row("49", json.dumps(ld)) + json_ld_row("4a")
        + json_row("4b", ["$", "$L4c", None, {"eventData": data}])
    )
    records = parse_event_page(page(flight), EN_URL)
    assert records and all(r.price_min_gel is None for r in records)


def test_clean_description_strips_markup_and_entities():
    from kartuli_ingest.common import clean_description

    assert clean_description("It&rsquo;s <b>great</b>.\n\n&nbsp;\n\nCome  along tonight, please") == "It’s great. Come along tonight, please"
    assert clean_description("   ") is None
    long = clean_description("word " * 600)
    assert long is not None and len(long) <= 1201 and long.endswith("…")


def test_clean_description_drops_stubs_and_boilerplate():
    from kartuli_ingest.common import clean_description

    assert clean_description(".") is None
    assert clean_description("Tickets on this event are non-refundable") is None
    assert clean_description("A real description of the evening, long enough.") is not None
