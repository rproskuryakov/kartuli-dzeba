"""Collects a spider's events and writes them to Postgres when it finishes.

Each page gives records in its own language, and the Georgian and English pages of a session
arrive separately, so nothing can be written until the crawl is over: the pipeline keeps every
record, then merges languages, drops sessions that have already started and upserts the rest.

With `-s DRY_RUN=1` it reports what it would write and leaves the database alone.
"""

from __future__ import annotations

import logging
from collections.abc import Iterable
from dataclasses import dataclass, replace
from datetime import datetime
from typing import Any

from scrapy.crawler import Crawler

from .common import merge_languages, tbilisi_now
from .models import SourceEvent
from .incremental import MAX_FAILED_SHARE, record_pages
from .place import in_tbilisi
from .venues import venue_geo
from .store import connect_with_retry, database_url, unmapped_categories, upsert_events

logger = logging.getLogger(__name__)


@dataclass
class Selection:
    events: list[SourceEvent]
    #: Sessions that had already started.
    past: int = 0
    #: Sessions in another city.
    elsewhere: int = 0


def select_events(records: Iterable[SourceEvent], now: datetime) -> Selection:
    """Merges languages, then keeps the upcoming sessions in (or possibly in) Tbilisi."""
    out = Selection(events=[])
    for e in merge_languages(records):
        if e.geo is None and (geo := venue_geo(e)):
            e = replace(e, geo=geo)
        # A several-day event (all-day) is still on until its last day, though it has started.
        if (e.end if e.all_day and e.end else e.start) < now:
            out.past += 1
        elif in_tbilisi(e) is False:
            out.elsewhere += 1
        else:
            out.events.append(e)
    return out


def name_source(spider: Any) -> str:
    """The `source` value of the pages a spider fetches (its `source` attribute, else its name)."""
    return getattr(spider, "source", None) or spider.name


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
            self.crawler.stats.inc_value("kartuli/records")
        return item

    def close_spider(self) -> None:
        name = self.crawler.spider.name if self.crawler.spider else "crawl"
        selection = select_events(self.records, tbilisi_now())
        events = selection.events
        logger.info(
            "%s: %d upcoming Tbilisi sessions (left out: %d already started, %d in other cities)",
            name, len(events), selection.past, selection.elsewhere,
        )
        for (source, slug), count in sorted(unmapped_categories(events).items()):
            logger.warning("%s: category %r has no entry in CATEGORY_MAP (%d sessions)", source, slug, count)
        if self.dry_run:
            logger.info("%s: dry run, nothing written", name)
            return
        try:
            with connect_with_retry(database_url()) as conn:
                with conn.transaction():
                    result = upsert_events(conn, events)
                    fetched = getattr(self.crawler.spider, "fetched_pages", set())
                    source = name_source(self.crawler.spider)
                    record_pages(conn, source, fetched)
                    failed = getattr(self.crawler.spider, "failed_pages", set()) - fetched
                    if failed and len(failed) <= MAX_FAILED_SHARE * max(len(fetched), 1):
                        record_pages(conn, source, failed, ok=False)
        except Exception:
            # Without this, the exception would only be logged and the run would count as a success.
            logger.exception("%s: could not write %d sessions to the database", name, len(events))
            self.crawler.stats.set_value("kartuli/store_failed", True)
            return
        logger.info(
            "%s: %d new, %d updated, %d skipped (no title)",
            name,
            result.inserted,
            result.updated,
            result.skipped,
        )
