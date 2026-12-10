"""Crawls tkt.ge: category sitemaps per language → show pages rendered in headless Chromium.

    uv run scrapy crawl tkt
    uv run scrapy crawl tkt -a categories=opera -s CLOSESPIDER_PAGECOUNT=10 -s DRY_RUN=1

Sitemaps are read one after another before any show is rendered, so that a show listed in
several categories keeps the first one in DEFAULT_CATEGORIES order and is rendered once per
language.
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Iterable
from typing import Any

from scrapy import Request, Spider
from scrapy.http import Response
from scrapy_playwright.page import PageMethod

from ..incremental import DEFAULT_RECRAWL_AFTER_HOURS, load_fresh_pages
from ..models import SourceEvent
from ..tkt import DEFAULT_CATEGORIES, ShowRef, category_sitemap_url, parse_show_page, parse_show_sitemap


#: True once the page holds a JSON-LD event with a start date.
EVENT_JSON_LD_PRESENT = """() => [...document.querySelectorAll('script[type="application/ld+json"]')]
    .some((s) => s.textContent.includes('"startDate"'))"""


class TktSpider(Spider):
    name = "tkt"
    source = "tkt.ge"
    allowed_domains = ["tkt.ge"]

    def __init__(self, categories: str | None = None, languages: str = "en,ka", **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self.categories = [c.strip() for c in categories.split(",")] if categories else list(DEFAULT_CATEGORIES)
        self.languages = [lang.strip() for lang in languages.split(",")]
        self.sitemaps = [(lang, c, category_sitemap_url(c, lang)) for lang in self.languages for c in self.categories]
        self.category_of: dict[str, str] = {}
        self.pages: dict[tuple[str, str], ShowRef] = {}
        self.fetched_pages: set[str] = set()
        self.failed_pages: set[str] = set()

    async def start(self) -> AsyncIterator[Request]:
        yield self._sitemap_request(0)

    def _sitemap_request(self, index: int) -> Request:
        lang, category, url = self.sitemaps[index]
        return Request(
            url,
            callback=self.parse_sitemap,
            errback=self.sitemap_failed,
            cb_kwargs={"index": index},
            meta={"lang": lang, "category": category, "index": index},
            dont_filter=True,
        )

    def parse_sitemap(self, response: Response, index: int) -> Iterable[Request]:
        lang, category = response.meta["lang"], response.meta["category"]
        for ref in parse_show_sitemap(response.text):
            if ref.lang != lang:
                continue
            self.category_of.setdefault(ref.show_id, category)
            self.pages.setdefault((lang, ref.show_id), ref)
        yield from self._next(index)

    def sitemap_failed(self, failure: Any) -> Iterable[Request]:
        self.logger.warning("sitemap failed: %s: %s", failure.request.url, failure.value)
        yield from self._next(failure.request.meta["index"])

    def _next(self, index: int) -> Iterable[Request]:
        if index + 1 < len(self.sitemaps):
            yield self._sitemap_request(index + 1)
            return
        # All sitemaps read: render show by show, each show's languages together, so a trial
        # run cut short by CLOSESPIDER_PAGECOUNT still merges.
        hours = self.crawler.settings.getfloat("RECRAWL_AFTER_HOURS", DEFAULT_RECRAWL_AFTER_HOURS)
        fresh = load_fresh_pages(self.source, hours)
        priority = len(self.category_of) * len(self.languages)
        for show_id, category in self.category_of.items():
            for lang in self.languages:
                ref = self.pages.get((lang, show_id))
                if ref is None:
                    continue
                priority -= 1
                if ref.url in fresh:
                    self.crawler.stats.inc_value("kartuli/pages_skipped")
                    continue
                yield Request(
                    ref.url,
                    callback=self.parse_show,
                    errback=self.show_failed,
                    cb_kwargs={"category": category},
                    priority=priority,
                    meta={
                        "playwright": True,
                        # The JSON-LD appears only after the page has fetched the show. The page
                        # never goes network-idle (background requests keep running), so wait for
                        # the JSON-LD itself.
                        "playwright_page_methods": [
                            PageMethod("wait_for_function", EVENT_JSON_LD_PRESENT, timeout=20_000)
                        ],
                    },
                )

    def show_failed(self, failure: Any) -> None:
        self.failed_pages.add(failure.request.url)

    def parse_show(self, response: Response, category: str) -> Iterable[SourceEvent]:
        records = parse_show_page(response.text, response.url, category)
        self.fetched_pages.add(response.url)
        self.crawler.stats.inc_value("kartuli/pages_ok" if records else "kartuli/pages_empty")
        if not records:
            self.logger.warning("no sessions on %s (not rendered, or nothing on sale)", response.url)
        yield from records
