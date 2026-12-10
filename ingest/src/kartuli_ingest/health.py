"""Decides whether a crawl worked, so a broken one fails loudly instead of quietly writing nothing.

A site that changes its markup, blocks our address or goes down doesn't raise an error in Scrapy:
the crawl just finishes with few or no events. The checks here turn that into a failed run, which
GitHub Actions reports by email.

Spiders count what they see in the stats under `kartuli/…` (`pages_ok` for a page that gave events,
`pages_empty` for one that gave none); the pipeline adds `records` and `store_failed`.
"""

from __future__ import annotations

import logging
from collections.abc import Mapping
from typing import Any

from scrapy import signals
from scrapy.crawler import Crawler

logger = logging.getLogger(__name__)

#: Trial runs and small crawls are too short to judge by ratios.
MIN_PAGES = 10
#: More than this share of event pages giving nothing means the parser no longer fits the site.
MAX_EMPTY_SHARE = 0.5
#: More than this share of requests answered with an error status means we are blocked or it is down.
MAX_ERROR_SHARE = 0.3


def crawl_problems(stats: Mapping[str, Any], reason: str) -> list[str]:
    """What went wrong in a finished crawl, as sentences for the log; empty when it looks healthy."""
    problems: list[str] = []
    if stats.get("kartuli/store_failed"):
        problems.append("writing to the database failed")
    if any(k.startswith("spider_exceptions/") for k in stats):
        problems.append("a parser raised an exception (see the log)")
    # A run cut short by CLOSESPIDER_* or an error says little about the site.
    if reason != "finished":
        return problems

    # An incremental run where every page was fetched recently legitimately finds nothing new.
    all_fresh = stats.get("kartuli/pages_skipped") and not stats.get("kartuli/pages_ok", 0) + stats.get("kartuli/pages_empty", 0)
    if not stats.get("kartuli/records") and not all_fresh:
        problems.append("no events were found at all; the site may have changed its pages or be blocking us")
    ok, empty = stats.get("kartuli/pages_ok", 0), stats.get("kartuli/pages_empty", 0)
    if ok + empty >= MIN_PAGES and empty / (ok + empty) > MAX_EMPTY_SHARE:
        problems.append(f"{empty} of {ok + empty} event pages gave no events; the markup may have changed")
    received = stats.get("response_received_count", 0)
    errors = sum(
        v
        for k, v in stats.items()
        if k.startswith("downloader/response_status_count/") and k.rsplit("/", 1)[-1][:1] in ("4", "5")
    )
    if received + errors >= MIN_PAGES and errors / max(received, 1) > MAX_ERROR_SHARE:
        problems.append(f"{errors} requests were answered with an error status")
    return problems


class HealthCheck:
    """Logs `crawl_problems` when the spider closes and makes `scrapy crawl` exit with status 1."""

    def __init__(self, crawler: Crawler) -> None:
        self.crawler = crawler

    @classmethod
    def from_crawler(cls, crawler: Crawler) -> HealthCheck:
        ext = cls(crawler)
        crawler.signals.connect(ext.spider_closed, signal=signals.spider_closed)
        return ext

    def spider_closed(self, spider: Any, reason: str) -> None:
        stats = self.crawler.stats
        problems = crawl_problems(stats.get_stats(), reason)
        for p in problems:
            logger.error("%s: %s", spider.name, p)
        if problems:
            # CoreStats writes this when the spider closes, and extensions loaded later run after it.
            stats.set_value("finish_reason_error", True)
