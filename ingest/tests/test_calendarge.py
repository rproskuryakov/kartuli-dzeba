"""calendar.ge parsing, on invented pages (no network)."""

import json

from kartuli_ingest.calendarge import event_urls, has_event, page_category, parse_event_page
from kartuli_ingest.store import categories_for

URL = "https://calendar.ge/en/e/winter-market-abc123"


def page(category="markets-fairs", **event):
    base = {
        "@type": "Event",
        "name": "Winter market",
        "startDate": "2026-12-27T08:00:00Z",
        "eventStatus": "https://schema.org/EventScheduled",
        "eventAttendanceMode": "https://schema.org/OfflineEventAttendanceMode",
        "image": ["https://calendar.ge/img/e/event.jpg"],
        "location": {
            "@type": "Place",
            "name": "Example Hotel",
            "address": {"@type": "PostalAddress", "streetAddress": "29 Example Ave", "addressLocality": "Tbilisi", "addressCountry": "Georgia"},
        },
        "offers": {"@type": "Offer", "url": "https://example.org/tickets"},
    }
    base.update(event)
    blob = json.dumps(base)
    cat = f'<dl><dt>Category</dt><dd><a href="/en/events?cat={category}">x</a></dd></dl>' if category else ""
    return f'<html><script type="application/ld+json">{blob}</script>{cat}</html>'


def test_event_page_gives_one_record_in_tbilisi_time():
    [e] = parse_event_page(page(), URL)
    assert (e.source, e.source_id, e.url) == ("calendar.ge", "winter-market-abc123", URL)
    assert e.start.isoformat() == "2026-12-27T12:00:00+04:00"
    assert e.title == {"en": "Winter market"} and e.venue == {"en": "Example Hotel"}
    assert e.venue_address == {"en": "29 Example Ave, Tbilisi"}
    assert e.source_category == "markets-fairs" and e.price_min_gel is None
    assert e.image_url is None and e.description is None  # the stock picture and boilerplate are not kept


def test_a_real_picture_is_kept():
    [e] = parse_event_page(page(image=["https://calendar.ge/img/e/real.jpg"]), URL)
    assert e.image_url == "https://calendar.ge/img/e/real.jpg"


def test_only_tbilisi_events_with_a_time_and_a_venue_are_kept():
    def at(city):
        return {"location": {"@type": "Place", "name": "Hall", "address": {"addressLocality": city}}}

    assert parse_event_page(page(**at("Berlin")), URL) == []
    assert parse_event_page(page(**at("Batumi")), URL) == []
    assert parse_event_page(page(**at("tbilisi")), URL) != []
    assert parse_event_page(page(startDate="2026-12-17"), URL) == []  # a holiday, no hour
    assert parse_event_page(page(location={"@type": "Place", "address": {"addressLocality": "Tbilisi"}}), URL) == []
    online = page(eventAttendanceMode="https://schema.org/OnlineEventAttendanceMode")
    assert parse_event_page(online, URL) == []
    assert parse_event_page(page(), "https://calendar.ge/ka/e/winter-market-abc123") == []


def test_category_and_sitemap():
    assert page_category(page("polyphony")) == "polyphony"
    assert page_category(page(None)) is None
    xml = """<urlset>
      <url><loc>https://calendar.ge/en/e/a-1</loc></url>
      <url><loc>https://calendar.ge/ka/e/a-1</loc></url>
      <url><loc>https://calendar.ge/en/e/a-1</loc></url>
      <url><loc>https://calendar.ge/en/o/organizer</loc></url>
      <url><loc>https://calendar.ge/en/events</loc></url>
    </urlset>"""
    assert event_urls(xml) == ["https://calendar.ge/en/e/a-1"]


def test_categories_map_to_ours():
    assert categories_for("calendar.ge", "polyphony") == ["music"]
    assert categories_for("calendar.ge", "opera-ballet") == ["theatre", "music"]
    assert categories_for("calendar.ge", "markets-fairs") == ["market"]
    assert categories_for("calendar.ge", "religious-holiday") == []


def test_a_page_with_an_event_abroad_is_not_empty():
    abroad = page(location={"@type": "Place", "name": "Hall", "address": {"addressLocality": "Berlin"}})
    assert parse_event_page(abroad, URL) == [] and has_event(abroad)
    assert not has_event("<html></html>")
