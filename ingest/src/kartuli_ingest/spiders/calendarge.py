"""Crawls calendar.ge: the sitemap lists the event pages (English ones are read), each has its event.

    uv run scrapy crawl calendarge -s DRY_RUN=1 -s CLOSESPIDER_PAGECOUNT=20

Its robots.txt allows event pages (it blocks /api/, /go/ and the account pages). The sitemap also
lists events abroad; the parser keeps only Tbilisi ones, so most of those pages are read for nothing,
which is cheap (about 360 English pages).
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from scrapy import Request, Spider
from scrapy.http import Response

from ..calendarge import SITEMAP_URL, SOURCE, event_urls, has_event, parse_event_page
from ..models import SourceEvent


class CalendarGeSpider(Spider):
    name = "calendarge"
    source = SOURCE
    allowed_domains = ["calendar.ge"]

    def __init__(self, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self.fetched_pages: set[str] = set()

    async def start(self):
        yield Request(SITEMAP_URL, callback=self.parse_sitemap)

    def parse_sitemap(self, response: Response) -> Iterable[Request]:
        for url in event_urls(response.text):
            yield Request(url, callback=self.parse_event)

    def parse_event(self, response: Response) -> Iterable[SourceEvent]:
        records = parse_event_page(response.text, response.url)
        self.fetched_pages.add(response.url)
        # A page whose event is abroad is read fine, just not kept; only a page with no event is empty.
        self.crawler.stats.inc_value("kartuli/pages_ok" if records or has_event(response.text) else "kartuli/pages_empty")
        yield from records
