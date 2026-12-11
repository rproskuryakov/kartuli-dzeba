"""Parsing of the schema.org event sites and the engineer-history day pages, on invented pages."""

import json
from datetime import date

from kartuli_ingest import engineer_history as eh
from kartuli_ingest import schema_sites as s
from kartuli_ingest.store import CATEGORY_MAP


def page(**event):
    base = {
        "@type": "Event",
        "name": "Jazz Night",
        "startDate": "2026-12-12T20:00:00+04:00",
        "eventAttendanceMode": "https://schema.org/OfflineEventAttendanceMode",
        "location": {"@type": "Place", "name": "Example Club", "address": {"streetAddress": "1 Example St", "addressLocality": "Tbilisi"},
                     "geo": {"latitude": 41.7, "longitude": 44.8}},
        "offers": {"@type": "Offer", "price": 25, "url": "https://tickets.example/jazz"},
    }
    base.update(event)
    return f'<html><script type="application/ld+json">{json.dumps(base)}</script></html>'


def test_a_timed_event_keeps_time_price_and_coordinates():
    e = s.parse_schema_event(s.page_event(page()), source="x", source_id="a", url="https://x/a")
    assert e.start.isoformat() == "2026-12-12T20:00:00+04:00" and not e.all_day
    assert e.price_min_gel == 25 and (e.geo.lat, e.geo.lng) == (41.7, 44.8)


def test_a_bare_date_is_all_day_unless_not_allowed():
    item = s.page_event(page(startDate="2026-12-12", endDate="2026-12-13"))
    e = s.parse_schema_event(item, source="x", source_id="a", url="u")
    assert e.all_day and e.start.isoformat() == "2026-12-12T05:00:00+04:00" and e.end.isoformat() == "2026-12-13T23:59:00+04:00"
    assert s.parse_schema_event(item, source="x", source_id="a", url="u", allow_all_day=False) is None


def test_other_cities_and_online_events_are_left_out():
    batumi = {"@type": "Place", "name": "Hall", "address": {"addressLocality": "Batumi"}}
    assert s.parse_schema_event(s.page_event(page(location=batumi)), source="x", source_id="a", url="u") is None
    online = page(eventAttendanceMode="https://schema.org/OnlineEventAttendanceMode")
    assert s.parse_schema_event(s.page_event(online), source="x", source_id="a", url="u") is None


def test_slug_dates_and_the_horizon():
    assert s.slug_day("https://tsnobari.ge/en/events/show-2026-12-13-1300") == date(2026, 12, 13)
    urls = ["https://x/events/a-2026-12-10/", "https://x/events/b-2026-12-12/", "https://x/events/c-2027-06-01/", "https://x/events/undated/"]
    assert s.upcoming(urls, date(2026, 12, 11), 45) == [urls[0], urls[1], urls[3]]


def test_tbilisievents_reads_english_pages_only():
    sitemap = "<loc>https://tbilisievents.ge/events/a-2026-12-12/</loc><loc>https://tbilisievents.ge/ru/events/a-2026-12-12/</loc><loc>https://tbilisievents.ge/kids/</loc>"
    assert s.tbilisievents_urls(sitemap) == ["https://tbilisievents.ge/events/a-2026-12-12/"]
    assert s.tbilisievents_section('<a href="/events/a-2026-12-12/">x</a><a href="/events/a-2026-12-12/">y</a>') == ["a-2026-12-12"]
    e = s.tbilisievents_event(page(), "https://tbilisievents.ge/events/a-2026-12-12/", "live-music")
    assert (e.source_id, e.source_category) == ("a-2026-12-12", "live-music")


def test_tsnobari_sessions_share_the_sellers_page_and_keywords_give_a_category():
    assert s.tsnobari_urls("<loc>https://tsnobari.ge/ka/events/a-2026-12-13-1300</loc>") == ["https://tsnobari.ge/en/events/a-2026-12-13-1300"]
    e = s.tsnobari_event(page(keywords="with-friends, jazz, seated"), "https://tsnobari.ge/en/events/a-2026-12-13-1300")
    assert e.url == "https://tickets.example/jazz" and e.source_id == "a-2026-12-13-1300" and e.source_category == "jazz"
    plain = s.tsnobari_event(page(offers=[], keywords="seated"), "https://tsnobari.ge/en/events/b-2026-12-13-1300")
    assert plain.url == "https://tsnobari.ge/en/events/b-2026-12-13-1300" and plain.source_category is None


def test_mertskhali_hubs_and_events():
    assert s.mertskhali_hubs(date(2026, 12, 11), 3) == [f"https://mertskhali.ge/en/events/{m}" for m in ("2026-12", "2027-01", "2027-02")]
    hub = '<a href="/en/events/a-b">x</a><a href="/en/events/2026-12">hub</a><a href="/en/events/a-b">y</a>'
    assert s.mertskhali_urls(hub) == ["https://mertskhali.ge/en/events/a-b"]
    e = s.mertskhali_event(page(keywords="Concerts"), "https://mertskhali.ge/en/events/a-b")
    assert e.source_category == "concerts" and "concerts" in CATEGORY_MAP["mertskhali.ge"]


def test_happeningnext_list_gives_urls_and_pages_need_a_time():
    listing = page(url="https://happeningnext.com/event/party-eid3a0abc")
    assert s.happeningnext_urls(listing) == ["https://happeningnext.com/event/party-eid3a0abc"]
    assert s.happeningnext_event(page(), "https://happeningnext.com/event/party-eid3a0abc").source_id == "eid3a0abc"
    assert s.happeningnext_event(page(startDate="2026-12-12"), "https://happeningnext.com/event/party-eid3a0abc") is None


def test_keen_sitemap_gives_english_pages_and_ids():
    sitemap = ("<loc>https://keen.events/en/tbilisi/event/74845-non-series-quince/</loc>"
               "<loc>https://keen.events/tbilisi/sobytie/4340-nazareth/</loc><loc>https://keen.events/en/tbilisi/performers/1-x/</loc>")
    assert s.keen_urls(sitemap) == ["https://keen.events/en/tbilisi/event/74845-non-series-quince/"]
    e = s.keen_event(page(), "https://keen.events/en/tbilisi/event/74845-non-series-quince/?r=%2Fen")
    assert e.source_id == "74845-non-series-quince" and e.url == "https://keen.events/en/tbilisi/event/74845-non-series-quince/"


DAY = """<div class="card lubacard"><div class="card"><img alt="t" class="lubacard-img" src="https://img.example/t.webp" />
<div class="lubacard-date">12 Декабря&nbsp; 13:00</div></div><div class="card-body">
<h5 class="lubacard-title">ТБИЛИСИ: Сололаки<br><div></div></h5>
<div class="lubacard-tags"><a class="lubacard-tag" href="/tours/peshehodnye">Пешеходные</a><a class="lubacard-tag" href="/tours/tbilisi">Тбилиси</a></div>
<div class="mt-auto lubacard-price"><span class="">
 80 ₾ </div></div><a class="image-card__btn" href="/tour/solotaki?startDate=2026-12-12&amp;event_id=36922"></a></div>
<div class="card lubacard"><div class="lubacard-date">12 Декабря 15:00</div><h5 class="lubacard-title">БАТУМИ: Тур<br></h5>
<div class="lubacard-tags"><a class="lubacard-tag" href="/tours/batumi">Батуми</a></div>
<a class="image-card__btn" href="/tour/batumi-tour?startDate=2026-12-12&amp;event_id=1"></a></div>"""


def test_engineer_history_day_page_gives_tbilisi_departures_only():
    [card] = eh.parse_day(DAY, date(2026, 12, 12))
    assert (card.hour, card.minute, card.price, card.tour, card.event_id) == (13, 0, 80.0, "solotaki", "36922")
    e = eh.to_event(card, "Площадь Свободы", "Описание")
    assert e.start.isoformat() == "2026-12-12T13:00:00+04:00" and e.url == "https://ge.engineer-history.com/tour/solotaki"
    assert e.source_category == "peshehodnye" and e.venue == {"ru": "Площадь Свободы"}


def test_engineer_history_tour_page_gives_the_meeting_point():
    html = '<meta name="description" content="Прогулка по старому городу с экскурсоводом и историями."><p>Место сбора:</p><p>Площадь Свободы, дом 2</p>'
    meeting, description = eh.parse_tour(html)
    assert meeting == "Площадь Свободы, дом 2" and "Прогулка" in description


def test_lectures_and_tours_have_their_own_categories():
    from kartuli_ingest.store import categories_for

    assert categories_for("events.tbiliseli.com", "lecture", "Lecture") == ["lecture"]
    assert categories_for("engineer-history.com", "peshehodnye", "Тур") == ["tour"]
