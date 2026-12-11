"""Crawls cavea.ge: the movies page lists what is showing; each movie page has its screenings.

    uv run scrapy crawl cavea -s DRY_RUN=1 -s CLOSESPIDER_PAGECOUNT=5

Only the films listed on /movies are read, not the thousands of old ones in the sitemap. Cinemas
outside Tbilisi (Batumi, Kutaisi) come through here too; the pipeline's place check drops them.
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from scrapy import Request, Spider
from scrapy.http import Response

from ..cinemas import CAVEA_ORIGIN, CAVEA_SOURCE, cavea_movie_links, parse_cavea_movie
from ..models import SourceEvent


class CaveaSpider(Spider):
    name = "cavea"
    source = CAVEA_SOURCE
    allowed_domains = ["cavea.ge"]

    def __init__(self, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self.fetched_pages: set[str] = set()

    async def start(self):
        yield Request(CAVEA_ORIGIN + "/movies", callback=self.parse_list)

    def parse_list(self, response: Response) -> Iterable[Request]:
        for url in cavea_movie_links(response.text):
            yield Request(url, callback=self.parse_movie)

    def parse_movie(self, response: Response) -> Iterable[SourceEvent]:
        records = parse_cavea_movie(response.text, response.url)
        self.fetched_pages.add(response.url)
        self.crawler.stats.inc_value("kartuli/pages_ok" if records else "kartuli/pages_empty")
        yield from records
