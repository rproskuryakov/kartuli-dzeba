from datetime import datetime

from kartuli_ingest.common import TBILISI
from kartuli_ingest.models import Geo, SourceEvent
from kartuli_ingest.place import in_tbilisi


def event(venue="", address=None, geo=None, title="Show") -> SourceEvent:
    return SourceEvent(
        source="t", source_id="1", url="https://example.com", title={"en": title},
        start=datetime(2026, 12, 20, 19, tzinfo=TBILISI), venue={"en": venue} if venue else {},
        venue_address={"en": address} if address else None, geo=geo, sold_out=False,
    )


def test_coordinates_decide_first():
    assert in_tbilisi(event(geo=Geo(41.70, 44.80))) is True
    assert in_tbilisi(event(geo=Geo(41.66, 41.68), venue="Batumi music centre")) is False
    # Rustavi, Mtskheta and Kutaisi are close enough to confuse a loose box, but outside it.
    for lat, lng in ((41.55, 44.99), (41.85, 44.72), (42.27, 42.70)):
        assert in_tbilisi(event(geo=Geo(lat, lng))) is False, (lat, lng)
    # The coordinates win over a venue name that mentions another city.
    assert in_tbilisi(event(geo=Geo(41.69, 44.80), venue="Batumi Restaurant")) is True


def test_address_names_the_city():
    assert in_tbilisi(event(address="Shota Rustaveli Ave. 25, Tbilisi")) is True
    assert in_tbilisi(event(address="თბილისი, რუსთაველის გამზ. 17")) is True
    assert in_tbilisi(event(address="Gorgasali St. 3, Batumi")) is False


def test_other_cities_in_venue_or_title_are_dropped():
    for venue in ("Batumi music centre", "Le Méridien Batumi", "Ozurgeti theatre", "Zugdidi Cultural Center",
                  "The Large Concert Hall of the Gori Cultural Center", "Батумский театр Батуми", "ბათუმის თეატრი"):
        assert in_tbilisi(event(venue=venue)) is False, venue
    assert in_tbilisi(event(title="Telavi wine festival")) is False


def test_rustaveli_and_other_lookalikes_stay():
    for venue in ("Rustaveli Theatre", "Marjanishvili Theatre", "რუსთაველის თეატრი", "Gorilla Bar", "Potion Lab",
                  "Griboedov Theatre", "Tbilisi Opera and Ballet Theatre", "Tbilisi Circus"):
        assert in_tbilisi(event(venue=venue)) is not False, venue


def test_unknown_when_nothing_tells():
    assert in_tbilisi(event(venue="Paper Box Bar")) is None


def test_selection_drops_started_sessions_and_other_cities_but_keeps_unknowns():
    from kartuli_ingest.pipelines import select_events

    now = datetime(2026, 12, 10, 12, tzinfo=TBILISI)
    keep = event(venue="Paper Box Bar")
    keep.source_id = "keep"
    batumi = event(venue="Batumi music centre")
    batumi.source_id = "batumi"
    past = event(venue="Paper Box Bar")
    past.source_id = "past"
    past.start = datetime(2026, 12, 9, 19, tzinfo=TBILISI)
    out = select_events([keep, batumi, past], now)
    assert [e.source_id for e in out.events] == ["keep"]
    assert (out.past, out.elsewhere) == (1, 1)


def test_georgian_names_of_other_towns():
    assert in_tbilisi(event(venue="ფოთის თეატრი")) is False
    assert in_tbilisi(event(venue="ფოთში")) is False
    assert in_tbilisi(event(venue="ფოთოლი")) is not False  # "leaf", not Poti
