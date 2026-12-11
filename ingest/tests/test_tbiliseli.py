"""Tbiliseli Events parsing, on invented pages (no network)."""

import json

from kartuli_ingest.store import categories_for
from kartuli_ingest.tbiliseli import card_categories, event_urls, language_of, parse_event_page

URL = "https://events.tbiliseli.com/e/winter-swap?lang=en"


def page(**event):
    base = {
        "@type": "Event",
        "name": "Winter swap",
        "startDate": "2026-12-19T16:00:00+04:00",
        "endDate": "2026-12-19T21:00:00+04:00",
        "eventStatus": "https://schema.org/EventScheduled",
        "eventAttendanceMode": "https://schema.org/OfflineEventAttendanceMode",
        "organizer": {"@type": "Organization", "name": "Tbiliseli Events"},
        "image": ["https://example.org/a.webp"],
        "location": {
            "@type": "Place",
            "name": "Example Cafe",
            "address": "1 Example St, Tbilisi",
            "geo": {"@type": "GeoCoordinates", "latitude": 41.7, "longitude": 44.8},
        },
        "offers": {"@type": "Offer", "url": "https://t.me/example/1", "price": "0"},
    }
    base.update(event)
    blob = json.dumps({"@context": "https://schema.org", "@graph": [{"@type": "BreadcrumbList"}, base]})
    return f'<html><script type="application/ld+json">{blob}</script></html>'


def test_event_page_gives_one_record():
    [e] = parse_event_page(page(), URL, "other")
    assert (e.source, e.source_id, e.url) == ("events.tbiliseli.com", "winter-swap", "https://events.tbiliseli.com/e/winter-swap")
    assert e.title == {"en": "Winter swap"} and e.venue == {"en": "Example Cafe"}
    assert e.start.isoformat() == "2026-12-19T16:00:00+04:00" and e.end.hour == 21
    assert e.geo.lat == 41.7 and e.venue_address == {"en": "1 Example St, Tbilisi"}
    assert e.source_category == "other" and e.price_min_gel == 0 and e.organizer is None


def test_title_language_follows_the_script():
    assert language_of("Рождественский маркет") == "ru"
    assert language_of("საახალწლო ბაზრობა") == "ka"
    assert language_of("Winter swap") == "en"
    [e] = parse_event_page(page(name="Рождественский маркет"), URL, None)
    assert e.title == {"ru": "Рождественский маркет"}


def test_pages_without_a_usable_event_give_nothing():
    assert parse_event_page("<html></html>", URL, None) == []
    assert parse_event_page(page(startDate="soon"), URL, None) == []
    assert parse_event_page(page(location={"@type": "Place"}), URL, None) == []
    online = page(eventAttendanceMode="https://schema.org/OnlineEventAttendanceMode")
    assert parse_event_page(online, URL, None) == []
    assert parse_event_page(page(), "https://example.org/e/winter-swap", None) == []


def test_a_real_organiser_is_kept():
    [e] = parse_event_page(page(organizer={"@type": "Organization", "name": "Just Help"}), URL, None)
    assert e.organizer == "Just Help"


LIST = """
<article class="card"><a class="card-media" href="/e/winter-swap?lang=en"><span class="cat">lecture / workshop</span></a></article>
<article class="card"><a href="/e/rave-night?lang=en"><span class="cat">party</span></a></article>
<article class="card"><a href="/e/odd-one?lang=en"><span class="cat">Pop-up</span></a></article>
<article class="card"><a href="/e/no-label?lang=en"></a></article>
"""


def test_cards_give_categories_and_keep_unknown_labels():
    assert card_categories(LIST) == {"winter-swap": "lecture", "rave-night": "party", "odd-one": "pop-up"}


def test_sitemap_gives_event_pages_once():
    xml = """<urlset>
      <url><loc>https://events.tbiliseli.com/</loc></url>
      <url><loc>https://events.tbiliseli.com/e/winter-swap</loc>
        <xhtml:link rel="alternate" href="https://events.tbiliseli.com/e/winter-swap?lang=ru"/></url>
      <url><loc>https://events.tbiliseli.com/e/winter-swap?lang=ru</loc></url>
      <url><loc>https://events.tbiliseli.com/venues/cafe</loc></url>
    </urlset>"""
    assert event_urls(xml) == ["https://events.tbiliseli.com/e/winter-swap"]


def test_swaps_and_markets_become_market_whatever_the_site_calls_them():
    for title in ("Winter swap", "Рождественский маркет", "Ярмарка мастеров", "Craft fair at the palace", "Flea sale"):
        assert categories_for("events.tbiliseli.com", "other", title)[:1] == ["market"], title
    assert categories_for("events.tbiliseli.com", "lecture", "Маркетинг для всех") == ["lecture"]
    assert categories_for("events.tbiliseli.com", "party", "Rave night") == ["nightlife"]
    assert categories_for("events.tbiliseli.com", "festival", "Wine festival") == []
