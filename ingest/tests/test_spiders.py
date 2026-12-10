"""Spider discovery logic, driven with hand-made responses (no network)."""

from scrapy.http import HtmlResponse, Request, XmlResponse
from scrapy.utils.test import get_crawler

from kartuli_ingest.spiders.biletebi import BiletebiSpider
from kartuli_ingest.spiders.tkt import TktSpider

EN_URL = "https://tkt.ge/en/show/33586/keto-and-kote"
KA_URL = "https://tkt.ge/show/33586/qeto-da-kote"


def xml_response(request: Request, body: str) -> XmlResponse:
    return XmlResponse(url=request.url, body=body.encode(), request=request)


def urlset(*locs: str) -> str:
    return "<urlset>" + "".join(f"<url><loc>{loc}</loc></url>" for loc in locs) + "</urlset>"


def make(spider_class, **kwargs):
    """A spider with a crawler; RECRAWL_AFTER_HOURS=0 means no database lookup."""
    crawler = get_crawler(spider_class, {"RECRAWL_AFTER_HOURS": 0})
    return spider_class.from_crawler(crawler, **kwargs)


def test_biletebi_follows_chosen_sitemaps_and_keeps_event_pages():
    spider = make(BiletebiSpider, categories="theatres", languages="en")
    assert spider.sitemap_follow == [r"/sitemaps/(theatres)\.xml$"]
    entries = [
        {"loc": "https://biletebi.ge/sitemaps/theatres.xml"},
        {"loc": "https://biletebi.ge/en/theatres"},
        {"loc": "https://biletebi.ge/en/theatres/jinsebis-taoba-14"},
        {"loc": "https://biletebi.ge/theatres/jinsebis-taoba-14"},
    ]
    assert [e["loc"] for e in spider.sitemap_filter(entries)] == [
        "https://biletebi.ge/sitemaps/theatres.xml",
        "https://biletebi.ge/en/theatres/jinsebis-taoba-14",
    ]


def test_tkt_reads_all_sitemaps_then_renders_each_show_once_per_language():
    spider = make(TktSpider, categories="opera,newyear")
    assert [url for _, _, url in spider.sitemaps] == [
        "https://tkt.ge/en/opera/sitemap.xml",
        "https://tkt.ge/en/newyear/sitemap.xml",
        "https://tkt.ge/opera/sitemap.xml",
        "https://tkt.ge/newyear/sitemap.xml",
    ]
    bodies = [
        urlset(EN_URL),
        urlset(EN_URL, "https://tkt.ge/en/show/2/new-year-gala"),
        urlset(KA_URL),
        None,  # this sitemap fails; the crawl goes on
    ]

    request = spider._sitemap_request(0)
    show_requests: list[Request] = []
    for body in bodies:
        if body is None:
            failure = type("Failure", (), {"request": request, "value": "HTTP 404"})()
            out = list(spider.sitemap_failed(failure))
        else:
            out = list(request.callback(xml_response(request, body), **request.cb_kwargs))
        # Each sitemap response leads to the next sitemap, and the last to the shows.
        if out and out[0].callback == spider.parse_sitemap:
            assert len(out) == 1
            request = out[0]
        else:
            show_requests = out

    assert [(r.url, r.cb_kwargs["category"]) for r in show_requests] == [
        # Listed under opera and newyear: rendered once per language, under opera.
        (EN_URL, "opera"),
        (KA_URL, "opera"),
        ("https://tkt.ge/en/show/2/new-year-gala", "newyear"),
    ]
    assert all(r.meta["playwright"] for r in show_requests)
    # Scrapy takes higher priority first, so shows are rendered in this order.
    assert [r.priority for r in show_requests] == sorted((r.priority for r in show_requests), reverse=True)


def test_tkt_show_page_yields_sessions():
    spider = TktSpider.from_crawler(get_crawler(TktSpider))
    html = """<script type="application/ld+json">{"@type":"Event","@id":"x#event-7","name":"Gala",
      "startDate":"2026-12-31T19:00:00Z","location":{"name":"Philharmonic"}}</script>"""
    request = Request("https://tkt.ge/en/show/2/new-year-gala")
    response = HtmlResponse(url=request.url, body=html.encode(), request=request, encoding="utf-8")
    [event] = list(spider.parse_show(response, category="newyear"))
    assert event.source_id == "show/2#7"
    assert event.source_category == "newyear"
    assert spider.crawler.stats.get_value("kartuli/pages_ok") == 1


def test_biletebi_skips_pages_fetched_recently(monkeypatch):
    spider = make(BiletebiSpider, categories="theatres", languages="en")
    spider._fresh = {"https://biletebi.ge/en/theatres/old-show"}
    entries = [
        {"loc": "https://biletebi.ge/sitemaps/theatres.xml"},
        {"loc": "https://biletebi.ge/en/theatres/old-show"},
        {"loc": "https://biletebi.ge/en/theatres/new-show"},
    ]
    assert [e["loc"] for e in spider.sitemap_filter(entries)] == [
        "https://biletebi.ge/sitemaps/theatres.xml",
        "https://biletebi.ge/en/theatres/new-show",
    ]
    assert spider.crawler.stats.get_value("kartuli/pages_skipped") == 1


def test_tkt_skips_pages_fetched_recently(monkeypatch):
    monkeypatch.setattr("kartuli_ingest.spiders.tkt.load_fresh_pages", lambda source, hours: {EN_URL})
    spider = make(TktSpider, categories="opera", languages="en,ka")
    spider.category_of = {"33586": "opera"}
    spider.pages = {
        ("en", "33586"): type("R", (), {"url": EN_URL})(),
        ("ka", "33586"): type("R", (), {"url": KA_URL})(),
    }
    out = list(spider._next(len(spider.sitemaps) - 1))
    assert [r.url for r in out] == [KA_URL]
    assert spider.crawler.stats.get_value("kartuli/pages_skipped") == 1


def test_fetched_pages_are_remembered_for_the_pipeline():
    spider = make(TktSpider)
    request = Request(EN_URL)
    response = HtmlResponse(url=EN_URL, body=b"<html></html>", request=request, encoding="utf-8")
    assert list(spider.parse_show(response, category="opera")) == []
    assert spider.fetched_pages == {EN_URL}


def test_failed_show_pages_are_remembered():
    spider = make(TktSpider)
    spider.show_failed(type("Failure", (), {"request": Request(EN_URL)})())
    assert spider.failed_pages == {EN_URL}
