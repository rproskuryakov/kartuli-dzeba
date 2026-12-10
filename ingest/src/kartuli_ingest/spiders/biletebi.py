"""Crawls biletebi.ge: sitemap index → chosen category sitemaps → event pages (plain HTML).

    uv run scrapy crawl biletebi
    uv run scrapy crawl biletebi -a categories=concerts,theatres -s CLOSESPIDER_PAGECOUNT=20 -s DRY_RUN=1
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from typing import Any

from scrapy.http import Response
from scrapy.spiders import SitemapSpider

from ..biletebi import DEFAULT_CATEGORY_SITEMAPS, SITEMAP_INDEX_URL, event_page_ref, parse_event_page
from ..incremental import DEFAULT_RECRAWL_AFTER_HOURS, load_fresh_pages
from ..models import SourceEvent


class BiletebiSpider(SitemapSpider):
    name = "biletebi"
    source = "biletebi.ge"
    allowed_domains = ["biletebi.ge"]
    sitemap_urls = [SITEMAP_INDEX_URL]

    def __init__(self, categories: str | None = None, languages: str = "en,ka", **kwargs: Any) -> None:
        chosen = [c.strip() for c in categories.split(",")] if categories else list(DEFAULT_CATEGORY_SITEMAPS)
        self.sitemap_follow = [rf"/sitemaps/({'|'.join(map(re.escape, chosen))})\.xml$"]
        self.languages = {lang.strip() for lang in languages.split(",")}
        super().__init__(**kwargs)
        self.fetched_pages: set[str] = set()
        self._fresh: set[str] | None = None

    def sitemap_filter(self, entries: Iterable[dict[str, Any]]) -> Iterable[dict[str, Any]]:
        # Keep sitemap links (for the index) and event pages in the chosen languages; category
        # index pages such as /en/concerts are left out.
        if self._fresh is None:
            hours = self.crawler.settings.getfloat("RECRAWL_AFTER_HOURS", DEFAULT_RECRAWL_AFTER_HOURS)
            self._fresh = load_fresh_pages(self.source, hours)
        for entry in entries:
            loc = entry.get("loc", "")
            if loc.endswith(".xml"):
                yield entry
            elif (ref := event_page_ref(loc)) and ref.lang in self.languages:
                if loc in self._fresh:
                    self.crawler.stats.inc_value("kartuli/pages_skipped")
                else:
                    yield entry

    def parse(self, response: Response, **kwargs: Any) -> Iterable[SourceEvent]:
        records = parse_event_page(response.text, response.url)
        self.fetched_pages.add(response.url)
        self.crawler.stats.inc_value("kartuli/pages_ok" if records else "kartuli/pages_empty")
        if not records:
            self.logger.warning("no sessions on %s", response.url)
        yield from records
