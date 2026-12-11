"""Crawls fomocinema.ge: the home page lists the screenings; film pages add any it leaves out.

    uv run scrapy crawl fomocinema -s DRY_RUN=1
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from scrapy import Request, Spider
from scrapy.http import Response

from ..cinemas import FOMO_ORIGIN, FOMO_SOURCE, fomo_film_links, parse_fomo_page
from ..models import SourceEvent


class FomoCinemaSpider(Spider):
    name = "fomocinema"
    source = FOMO_SOURCE
    allowed_domains = ["fomocinema.ge"]

    def __init__(self, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self.fetched_pages: set[str] = set()

    async def start(self):
        yield Request(FOMO_ORIGIN + "/", callback=self.parse_home)

    def parse_home(self, response: Response) -> Iterable[Any]:
        yield from self.parse_page(response)
        for url in fomo_film_links(response.text):
            yield Request(url, callback=self.parse_page)

    def parse_page(self, response: Response) -> Iterable[SourceEvent]:
        # Showtimes change, so these pages are read on every crawl (there are only a few).
        records = parse_fomo_page(response.text)
        self.fetched_pages.add(response.url)
        self.crawler.stats.inc_value("kartuli/pages_ok" if records else "kartuli/pages_empty")
        yield from records
