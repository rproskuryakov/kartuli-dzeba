"""tkt.ge parsing, on synthetic rendered pages in the shape tkt.ge produces once its scripts have
run: one JSON-LD event per session, its @id ending in #event-<session id>."""

import json

from kartuli_ingest.common import iso, merge_languages
from kartuli_ingest.models import Geo
from kartuli_ingest.tkt import ShowRef, parse_show_page, parse_show_sitemap, show_ref

EN_URL = "https://tkt.ge/en/show/33586/keto-and-kote"
KA_URL = "https://tkt.ge/show/33586/qeto-da-kote"


def session(session_id: str, start: str, offer: dict, lang: str = "en") -> dict:
    en = lang == "en"
    return {
        "@context": "https://schema.org",
        "@type": "MusicEvent",
        "@id": f"{EN_URL if en else KA_URL}#event-{session_id}",
        "name": "Keto and Kote" if en else "ქეთო და კოტე",
        "startDate": start,
        "eventStatus": "https://schema.org/EventScheduled",
        "location": {
            "@type": "Place",
            "name": "Tbilisi Opera and Ballet Theatre" if en else "თბილისის ოპერისა და ბალეტის თეატრი",
            "address": {"@type": "PostalAddress", "streetAddress": "25 Shota Rustaveli Ave, Tbilisi", "addressCountry": "GE"},
            "geo": {"@type": "GeoCoordinates", "latitude": 41.6984, "longitude": 44.7984},
        },
        "offers": {"@type": "Offer", "priceCurrency": "GEL", **offer},
        "image": ["https://static.tkt.ge/img/cover.jpg"],
    }


def ld(value: object) -> str:
    return f'<script type="application/ld+json">{json.dumps(value, ensure_ascii=False)}</script>'


BREADCRUMBS = ld({"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": []})


def rendered_page(lang: str = "en") -> str:
    sold_out = {"price": "20.00", "availability": "https://schema.org/SoldOut"}
    on_sale = {"availability": "https://schema.org/InStock"}
    return (
        f"<!DOCTYPE html><html><head>{BREADCRUMBS}"
        f"{ld(session('510100', '2026-12-10T15:00:00Z', sold_out, lang))}"
        f"{ld(session('509540', '2026-12-11T15:00:00Z', on_sale, lang))}"
        "</head><body></body></html>"
    )


def test_show_urls_give_language_id_and_slug():
    assert show_ref(EN_URL) == ShowRef(EN_URL, "en", "33586", "keto-and-kote")
    assert show_ref(KA_URL).lang == "ka"
    assert show_ref("https://tkt.ge/ru/show/1/x").lang == "ru"
    assert show_ref("https://tkt.ge/az/show/1/x") is None
    assert show_ref("https://tkt.ge/en/theatre/rustaveli-theatre") is None
    assert show_ref("https://example.com/en/show/1/x") is None


def test_sitemaps_keep_only_show_pages():
    xml = """<urlset><url><loc>https://tkt.ge/en/theatre</loc></url>
      <url><loc>https://tkt.ge/en/theatre/rustaveli-theatre</loc></url>
      <url><loc>https://tkt.ge/en/show/9374/jeans-generation</loc></url></urlset>"""
    assert [r.show_id for r in parse_show_sitemap(xml)] == ["9374"]


def test_a_rendered_page_gives_one_record_per_session():
    records = parse_show_page(rendered_page(), EN_URL, "opera")
    assert len(records) == 2
    r = records[0]
    assert r.source == "tkt.ge"
    assert r.source_id == "show/33586#510100"
    assert r.url == EN_URL
    assert r.title == {"en": "Keto and Kote"}
    assert r.source_category == "opera"
    assert iso(r.start) == "2026-12-10T19:00:00+04:00"
    assert r.venue == {"en": "Tbilisi Opera and Ballet Theatre"}
    assert r.venue_address == {"en": "25 Shota Rustaveli Ave, Tbilisi"}
    assert r.geo == Geo(41.6984, 44.7984)
    assert (r.price_min_gel, r.price_max_gel) == (20, 20)
    assert r.sold_out is True
    assert r.status == "scheduled"
    assert r.image_url == "https://static.tkt.ge/img/cover.jpg"
    # A session on sale with no price shown keeps the price out rather than inventing one.
    assert records[1].price_min_gel is None
    assert records[1].sold_out is False


def test_georgian_and_english_pages_share_session_ids_and_merge():
    merged = merge_languages(parse_show_page(rendered_page("en"), EN_URL) + parse_show_page(rendered_page("ka"), KA_URL))
    assert len(merged) == 2
    assert merged[0].title == {"en": "Keto and Kote", "ka": "ქეთო და კოტე"}
    assert merged[0].venue == {"en": "Tbilisi Opera and Ballet Theatre", "ka": "თბილისის ოპერისა და ბალეტის თეატრი"}
    assert merged[0].url == EN_URL


def test_price_ranges_from_aggregate_offer_graph_and_arrays():
    graph = {
        "@context": "https://schema.org",
        "@graph": [
            {
                **session("1", "2026-12-20T16:00:00Z", {}),
                "@type": "TheaterEvent",
                "offers": [{"@type": "AggregateOffer", "lowPrice": "15", "highPrice": "45", "availability": "https://schema.org/InStock"}],
            }
        ],
    }
    [record] = parse_show_page(ld(graph), EN_URL)
    assert (record.price_min_gel, record.price_max_gel) == (15, 45)


def test_an_unrendered_shell_or_a_page_without_events_gives_nothing():
    assert parse_show_page('<html><head></head><body><div id="__next"></div></body></html>', EN_URL) == []
    assert parse_show_page(BREADCRUMBS, EN_URL) == []
    assert parse_show_page(rendered_page(), "https://tkt.ge/en/theatre") == []


def test_the_show_text_is_read_from_the_page_body_not_the_sales_template_in_json_ld():
    ld_with_template = session("510100", "2026-12-10T15:00:00Z", {"availability": "https://schema.org/InStock"})
    ld_with_template["description"] = "Buy tickets for Keto and Kote online. View the schedule at the Opera."
    body = (
        '<div class="relative grow overflow-hidden"><div class="absolute left-0 right-0 top-0 text-sm leading-6">'
        "<div>A lyrical comedy about two Tbilisi rascals.</div><div>Cast: <b>Keto</b> and Kote.</div></div></div>"
        '<div class="absolute left-0 right-0 top-0 leading-6"><div>A second copy for the other layout, should not be read twice.</div></div>'
    )
    page = f"<html><head>{ld(ld_with_template)}</head><body>{body}</body></html>"
    [record] = parse_show_page(page, EN_URL)
    assert record.description == {"en": "A lyrical comedy about two Tbilisi rascals. Cast: Keto and Kote."}
    # No such block: no description, and the template is not used as a fallback.
    [bare] = parse_show_page(f"<html><head>{ld(ld_with_template)}</head><body></body></html>", EN_URL)
    assert bare.description is None
