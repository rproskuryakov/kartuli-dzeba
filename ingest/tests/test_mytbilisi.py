"""mytbilisi.ge parsing and all-day events, on invented pages (no network)."""

import json
from datetime import datetime, timedelta, timezone

from kartuli_ingest.mytbilisi import event_urls, parse_event_page
from kartuli_ingest.pipelines import select_events
from kartuli_ingest.store import to_row

URL = "https://mytbilisi.ge/events/winter-fair-2026-12-12"
TBILISI = timezone(timedelta(hours=4))


def page(**event):
    base = {
        "@type": "Event",
        "name": "Winter Fair",
        "startDate": "2026-12-12",
        "endDate": "2026-12-13",
        "eventAttendanceMode": "https://schema.org/OfflineEventAttendanceMode",
        "location": {"@type": "Place", "name": "Example Hotel", "address": {"@type": "PostalAddress", "streetAddress": "1 Example St, Tbilisi", "addressLocality": "Tbilisi"}},
    }
    base.update(event)
    blob = json.dumps({"@context": "https://schema.org", "@graph": [{"@type": "WebSite"}, base]})
    meta = (
        '<meta name="description" content="A two-day market with local makers selling handmade gifts and treats.">'
        '<meta property="og:image" content="https://mytbilisi.ge/img/og/fair.jpg">'
    )
    return f'<html><head>{meta}<script type="application/ld+json">{blob}</script></head></html>'


def test_event_links_are_listed_once_and_evergreen_pages_have_no_event():
    html = '<a href="/events/a-1">x</a><a href="/events/a-1">y</a><a href="/events">all</a><a href="/events/b-2">z</a>'
    assert event_urls(html) == ["https://mytbilisi.ge/events/a-1", "https://mytbilisi.ge/events/b-2"]
    assert parse_event_page("<html>Dry Bridge Market, open daily</html>", URL) == []


def test_dates_only_make_an_all_day_event_from_05_00_to_the_end_of_the_last_day():
    [e] = parse_event_page(page(), URL)
    assert e.all_day is True
    assert e.start.isoformat() == "2026-12-12T05:00:00+04:00"
    assert e.end.isoformat() == "2026-12-13T23:59:00+04:00"
    assert e.source_id == "winter-fair-2026-12-12" and e.venue_address == {"en": "1 Example St, Tbilisi, Tbilisi"}
    assert e.image_url == "https://mytbilisi.ge/img/og/fair.jpg" and "two-day market" in e.description["en"]


def test_a_single_date_is_a_one_day_event():
    [e] = parse_event_page(page(endDate="2026-12-12"), URL)
    assert e.start.isoformat() == "2026-12-12T05:00:00+04:00" and e.end.isoformat() == "2026-12-12T23:59:00+04:00"


def test_a_page_that_gives_a_time_is_an_ordinary_event():
    [e] = parse_event_page(page(startDate="2026-12-12T19:00:00+04:00", endDate="2026-12-12T22:00:00+04:00"), URL)
    assert e.all_day is False and e.start.isoformat() == "2026-12-12T19:00:00+04:00"


def test_online_events_and_other_cities_are_left_out():
    batumi = {"@type": "Place", "name": "Hall", "address": {"addressLocality": "Batumi"}}
    assert parse_event_page(page(location=batumi), URL) == []
    assert parse_event_page(page(eventAttendanceMode="https://schema.org/OnlineEventAttendanceMode"), URL) == []


def test_the_row_carries_the_flag():
    [e] = parse_event_page(page(), URL)
    assert to_row(e)["all_day"] is True


def test_a_run_that_has_started_stays_until_its_last_day():
    [e] = parse_event_page(page(startDate="2026-12-01", endDate="2027-01-14"), URL)
    now = datetime(2026, 12, 20, 12, 0, tzinfo=TBILISI)
    assert select_events([e], now).events == [e]
    assert select_events([e], datetime(2027, 1, 15, 0, 0, tzinfo=TBILISI)).events == []
