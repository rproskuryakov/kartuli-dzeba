from datetime import datetime, timezone

from kartuli_ingest.districts import district_for
from kartuli_ingest.models import Geo, SourceEvent
from kartuli_ingest.pipelines import select_events
from kartuli_ingest.venues import venue_key


def test_known_places_land_in_their_districts():
    assert district_for(Geo(41.6984, 44.7984)) == "Mtatsminda"  # the opera, on Rustaveli Avenue
    assert district_for(Geo(41.7088, 44.7946)) == "Chugureti"  # Marjanishvili Theatre
    assert district_for(Geo(41.6885, 44.8095)) == "Old Tbilisi"  # the sulphur baths
    assert district_for(Geo(41.7274, 44.7714)) == "Saburtalo"
    assert district_for(Geo(41.6938, 44.8858)) == "Samgori"  # Cavea East Point
    assert district_for(Geo(41.657, 44.919)) == "Samgori"  # Cavea Tbilisi Mall


def test_far_from_every_centre_is_no_district():
    assert district_for(Geo(41.7914, 44.8146)) is None  # Gldani
    assert district_for(None) is None


def test_venue_keys_ignore_punctuation_and_case():
    assert venue_key("Theatre ,,Modi Nakhe''") == venue_key("theatre  modi nakhe")


def test_a_venue_known_by_name_gets_coordinates_in_the_pipeline(monkeypatch):
    monkeypatch.setattr("kartuli_ingest.venues.known_venues", lambda: {venue_key("Liberty Theatre"): Geo(41.6945, 44.7993)})
    e = SourceEvent(
        source="biletebi.ge", source_id="x#1", url="https://biletebi.ge/x", title={"en": "A play"},
        source_category="theatres", start=datetime(2030, 1, 1, tzinfo=timezone.utc),
        venue={"en": "Liberty Theatre"}, geo=None, sold_out=False,
    )
    [out] = select_events([e], datetime(2026, 1, 1, tzinfo=timezone.utc)).events
    assert out.geo == Geo(41.6945, 44.7993)
