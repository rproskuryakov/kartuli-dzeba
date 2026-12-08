"""Collects a spider's events and writes them to Postgres when it finishes.

Each page gives records in its own language, and the Georgian and English pages of a session
arrive separately, so nothing can be written until the crawl is over: the pipeline keeps every
record, then merges languages, drops sessions that have already started and upserts the rest.

With `-s DRY_RUN=1` it reports what it would write and leaves the database alone.
"""

from __future__ import annotations

import logging
from typing import Any

import psycopg
from scrapy.crawler import Crawler

from .common import merge_languages, tbilisi_now
from .models import SourceEvent
from .store import database_url, upsert_events

logger = logging.getLogger(__name__)


class PostgresPipeline:
    def __init__(self, crawler: Crawler) -> None:
        self.crawler = crawler
        self.dry_run = crawler.settings.getbool("DRY_RUN")
        self.records: list[SourceEvent] = []

    @classmethod
    def from_crawler(cls, crawler: Crawler) -> PostgresPipeline:
        return cls(crawler)

    def process_item(self, item: Any) -> Any:
        if isinstance(item, SourceEvent):
            self.records.append(item)
        return item

    def close_spider(self) -> None:
        name = self.crawler.spider.name if self.crawler.spider else "crawl"
        now = tbilisi_now()
        events = [e for e in merge_languages(self.records) if e.start >= now]
        if self.dry_run:
            logger.info("%s: %d upcoming sessions (dry run, nothing written)", name, len(events))
            return
        with psycopg.connect(database_url()) as conn:
            result = upsert_events(conn, events)
        logger.info(
            "%s: %d upcoming sessions; %d new, %d updated, %d skipped (no title)",
            name,
            len(events),
            result.inserted,
            result.updated,
            result.skipped,
        )
