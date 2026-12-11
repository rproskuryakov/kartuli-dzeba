"""Crawls events.tbiliseli.com: the list page gives each event's category, the sitemap lists the
current event pages, and each page has its event as JSON-LD.

    uv run scrapy crawl tbiliseli -s DRY_RUN=1 -s CLOSESPIDER_PAGECOUNT=10

Its robots.txt allows event pages. The pages are read on every crawl (about 350), because organisers
change times; the crawl's delay setting keeps that to roughly one request a second.
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from scrapy import Request, Spider
from scrapy.http import Response

from ..models import SourceEvent
from ..tbiliseli import LIST_URL, SITEMAP_URL, SOURCE, card_categories, event_urls, parse_event_page


class TbiliseliSpider(Spider):
    name = "tbiliseli"
    source = SOURCE
    allowed_domains = ["events.tbiliseli.com"]

    def __init__(self, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self.fetched_pages: set[str] = set()
        self.categories: dict[str, str] = {}

    async def start(self):
        # The list page first: without its categories every event would arrive uncategorised.
        yield Request(LIST_URL, callback=self.parse_list)

    def parse_list(self, response: Response) -> Iterable[Request]:
        self.categories = card_categories(response.text)
        if not self.categories:
            self.logger.warning("no category labels on the list page; has its markup changed?")
        yield Request(SITEMAP_URL, callback=self.parse_sitemap)

    def parse_sitemap(self, response: Response) -> Iterable[Request]:
        for url in event_urls(response.text):
            yield Request(url, callback=self.parse_event)

    def parse_event(self, response: Response) -> Iterable[SourceEvent]:
        slug = response.url.split("?")[0].rstrip("/").rsplit("/", 1)[-1]
        records = parse_event_page(response.text, response.url, self.categories.get(slug))
        self.fetched_pages.add(response.url)
        self.crawler.stats.inc_value("kartuli/pages_ok" if records else "kartuli/pages_empty")
        if not records:
            self.logger.info("no usable event on %s", response.url)
        yield from records
