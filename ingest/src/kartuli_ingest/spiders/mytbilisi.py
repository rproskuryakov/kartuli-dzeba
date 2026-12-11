"""Crawls mytbilisi.ge: the events page links the event pages, each has its event as JSON-LD.

    uv run scrapy crawl mytbilisi -s DRY_RUN=1

Its robots.txt allows these pages (it blocks /admin and /my-tbilisi). About 35 pages, plain HTTP.
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from scrapy import Request, Spider
from scrapy.http import Response

from ..models import SourceEvent
from ..mytbilisi import LIST_URL, SOURCE, event_urls, parse_event_page


class MyTbilisiSpider(Spider):
    name = "mytbilisi"
    source = SOURCE
    allowed_domains = ["mytbilisi.ge"]

    def __init__(self, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self.fetched_pages: set[str] = set()

    async def start(self):
        yield Request(LIST_URL, callback=self.parse_list)

    def parse_list(self, response: Response) -> Iterable[Request]:
        for url in event_urls(response.text):
            yield Request(url, callback=self.parse_event)

    def parse_event(self, response: Response) -> Iterable[SourceEvent]:
        records = parse_event_page(response.text, response.url)
        self.fetched_pages.add(response.url)
        # Evergreen guide entries have no event; those are read fine, only a list full of them is a problem.
        self.crawler.stats.inc_value("kartuli/pages_ok" if records else "kartuli/pages_empty")
        yield from records
