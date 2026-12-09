"""The pipeline's close step, with a stand-in database."""

from datetime import timedelta

import psycopg
from scrapy.utils.test import get_crawler

from kartuli_ingest import pipelines
from kartuli_ingest.common import tbilisi_now
from kartuli_ingest.models import SourceEvent
from kartuli_ingest.spiders.biletebi import BiletebiSpider


def upcoming(source_id: str, venue: str) -> SourceEvent:
    return SourceEvent(
        source="biletebi.ge", source_id=source_id, url="https://biletebi.ge/en/concerts/x",
        title={"en": "Show"}, start=tbilisi_now() + timedelta(days=2), venue={"en": venue}, sold_out=False,
        source_category="concerts",
    )


def pipeline(**settings):
    crawler = get_crawler(BiletebiSpider, settings)
    crawler.spider = BiletebiSpider.from_crawler(crawler)
    return pipelines.PostgresPipeline(crawler), crawler


def test_a_failed_database_write_marks_the_crawl_as_failed(monkeypatch):
    def down(url):
        raise psycopg.OperationalError("connection refused")

    monkeypatch.setattr(pipelines, "connect_with_retry", down)
    p, crawler = pipeline()
    p.process_item(upcoming("a", "Paper Box Bar"))
    p.close_spider()  # must not raise
    assert crawler.stats.get_value("kartuli/store_failed") is True
    assert crawler.stats.get_value("kartuli/records") == 1


def test_a_dry_run_never_connects(monkeypatch):
    monkeypatch.setattr(pipelines, "connect_with_retry", lambda url: (_ for _ in ()).throw(AssertionError("connected")))
    p, crawler = pipeline(DRY_RUN=True)
    p.process_item(upcoming("a", "Paper Box Bar"))
    p.process_item(upcoming("b", "Batumi music centre"))
    p.close_spider()
    assert crawler.stats.get_value("kartuli/store_failed") is None
