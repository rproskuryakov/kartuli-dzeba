"""Spiders for sites that publish schema.org `Event` JSON-LD (see `kartuli_ingest.schema_sites`).

    uv run scrapy crawl tbilisievents -s DRY_RUN=1
    uv run scrapy crawl tsnobari -s DRY_RUN=1 -s CLOSESPIDER_PAGECOUNT=20
    uv run scrapy crawl mertskhali -s DRY_RUN=1
    uv run scrapy crawl happeningnext -s DRY_RUN=1
    uv run scrapy crawl keen -s DRY_RUN=1

All four obey robots.txt (the default); pages are read on every crawl, one request a second.
"""

from __future__ import annotations

from collections.abc import Iterable
from datetime import date
from typing import Any

from scrapy import Request, Spider
from scrapy.http import Response

from .. import schema_sites as s
from ..common import sitemap_locs, tbilisi_now
from ..models import SourceEvent

#: How far ahead the sites with one page per session are read.
HORIZON_DAYS = 45


class _Base(Spider):
    def __init__(self, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self.fetched_pages: set[str] = set()

    def today(self) -> date:
        return tbilisi_now().date()

    def count(self, response: Response, records: list[SourceEvent], page: str | None = None) -> Iterable[SourceEvent]:
        self.fetched_pages.add(response.url)
        self.crawler.stats.inc_value("kartuli/pages_ok" if records else "kartuli/pages_empty")
        yield from records


class TbilisiEventsSpider(_Base):
    name = "tbilisievents"
    source = s.TBILISIEVENTS
    allowed_domains = ["tbilisievents.ge"]

    def __init__(self, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self.categories: dict[str, str] = {}
        self.sections_left = len(s.TBILISIEVENTS_SECTIONS)

    async def start(self):
        # The section pages first: the events carry no category of their own.
        for section in s.TBILISIEVENTS_SECTIONS:
            yield Request(f"{s.TBILISIEVENTS_ORIGIN}/{section}/", callback=self.parse_section, cb_kwargs={"section": section}, errback=self.section_failed, dont_filter=True)

    def section_failed(self, failure) -> Iterable[Request]:
        self.logger.warning("section page failed: %s", failure.request.url)
        yield from self.section_done()

    def parse_section(self, response: Response, section: str) -> Iterable[Request]:
        for slug in s.tbilisievents_section(response.text):
            self.categories.setdefault(slug, section)
        yield from self.section_done()

    def section_done(self) -> Iterable[Request]:
        self.sections_left -= 1
        if self.sections_left == 0:
            if not self.categories:
                self.logger.warning("no events on the section pages; has the markup changed?")
            yield Request(s.TBILISIEVENTS_SITEMAP, callback=self.parse_index)

    def parse_index(self, response: Response) -> Iterable[Request]:
        for loc in sitemap_locs(response.text):
            yield Request(loc, callback=self.parse_sitemap)

    def parse_sitemap(self, response: Response) -> Iterable[Request]:
        for url in s.upcoming(s.tbilisievents_urls(response.text), self.today(), HORIZON_DAYS):
            yield Request(url, callback=self.parse_event)

    def parse_event(self, response: Response) -> Iterable[SourceEvent]:
        slug = response.url.rstrip("/").rsplit("/", 1)[-1]
        e = s.tbilisievents_event(response.text, response.url, self.categories.get(slug))
        yield from self.count(response, [e] if e else [])


class TsnobariSpider(_Base):
    name = "tsnobari"
    source = s.TSNOBARI
    allowed_domains = ["tsnobari.ge"]

    async def start(self):
        yield Request(s.TSNOBARI_SITEMAP, callback=self.parse_sitemap)

    def parse_sitemap(self, response: Response) -> Iterable[Request]:
        for url in s.upcoming(s.tsnobari_urls(response.text), self.today(), HORIZON_DAYS):
            yield Request(url, callback=self.parse_event)

    def parse_event(self, response: Response) -> Iterable[SourceEvent]:
        e = s.tsnobari_event(response.text, response.url)
        yield from self.count(response, [e] if e else [])


class MertskhaliSpider(_Base):
    name = "mertskhali"
    source = s.MERTSKHALI
    allowed_domains = ["mertskhali.ge"]

    async def start(self):
        for hub in s.mertskhali_hubs(self.today()):
            yield Request(hub, callback=self.parse_hub)

    def parse_hub(self, response: Response) -> Iterable[Request]:
        for url in s.mertskhali_urls(response.text):
            yield Request(url, callback=self.parse_event)  # the scheduler drops repeats

    def parse_event(self, response: Response) -> Iterable[SourceEvent]:
        e = s.mertskhali_event(response.text, response.url)
        yield from self.count(response, [e] if e else [])


class KeenSpider(_Base):
    name = "keen"
    source = s.KEEN
    allowed_domains = ["keen.events"]

    async def start(self):
        yield Request(s.KEEN_SITEMAP, callback=self.parse_sitemap)

    def parse_sitemap(self, response: Response) -> Iterable[Request]:
        for url in s.keen_urls(response.text):
            yield Request(url, callback=self.parse_event)

    def parse_event(self, response: Response) -> Iterable[SourceEvent]:
        e = s.keen_event(response.text, response.url)
        yield from self.count(response, [e] if e else [])


class HappeningNextSpider(_Base):
    name = "happeningnext"
    source = s.HAPPENINGNEXT
    allowed_domains = ["happeningnext.com"]

    async def start(self):
        yield Request(s.HAPPENINGNEXT_URL, callback=self.parse_list)

    def parse_list(self, response: Response) -> Iterable[Request]:
        urls = s.happeningnext_urls(response.text)
        if not urls:
            self.logger.warning("no events on the Tbilisi page; has the markup changed?")
        for url in urls:
            yield Request(url, callback=self.parse_event)

    def parse_event(self, response: Response) -> Iterable[SourceEvent]:
        e = s.happeningnext_event(response.text, response.url)
        yield from self.count(response, [e] if e else [])
