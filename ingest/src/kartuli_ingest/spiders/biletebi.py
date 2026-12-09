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
from ..models import SourceEvent


class BiletebiSpider(SitemapSpider):
    name = "biletebi"
    allowed_domains = ["biletebi.ge"]
    sitemap_urls = [SITEMAP_INDEX_URL]

    def __init__(self, categories: str | None = None, languages: str = "en,ka", **kwargs: Any) -> None:
        chosen = [c.strip() for c in categories.split(",")] if categories else list(DEFAULT_CATEGORY_SITEMAPS)
        self.sitemap_follow = [rf"/sitemaps/({'|'.join(map(re.escape, chosen))})\.xml$"]
        self.languages = {lang.strip() for lang in languages.split(",")}
        super().__init__(**kwargs)

    def sitemap_filter(self, entries: Iterable[dict[str, Any]]) -> Iterable[dict[str, Any]]:
        # Keep sitemap links (for the index) and event pages in the chosen languages; category
        # index pages such as /en/concerts are left out.
        for entry in entries:
            loc = entry.get("loc", "")
            if loc.endswith(".xml"):
                yield entry
            elif (ref := event_page_ref(loc)) and ref.lang in self.languages:
                yield entry

    def parse(self, response: Response, **kwargs: Any) -> Iterable[SourceEvent]:
        records = parse_event_page(response.text, response.url)
        self.crawler.stats.inc_value("kartuli/pages_ok" if records else "kartuli/pages_empty")
        if not records:
            self.logger.warning("no sessions on %s", response.url)
        yield from records
