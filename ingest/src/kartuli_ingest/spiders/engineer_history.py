"""Crawls ge.engineer-history.com: a page for each of the next days lists the tour departures, and each
tour's page gives its meeting point and description.

    uv run scrapy crawl engineerhistory -s DRY_RUN=1

Its robots.txt blocks URLs with a query string, so the tour pages are fetched without one.
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from scrapy import Request, Spider
from scrapy.http import Response

from .. import engineer_history as eh
from ..common import tbilisi_now
from ..models import SourceEvent


class EngineerHistorySpider(Spider):
    name = "engineerhistory"
    source = eh.SOURCE
    allowed_domains = ["ge.engineer-history.com"]

    def __init__(self, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self.fetched_pages: set[str] = set()
        #: tour slug -> (meeting point, description), once its page has been read.
        self.tours: dict[str, tuple[str | None, str | None]] = {}
        #: departures waiting for their tour's page.
        self.waiting: dict[str, list[eh.Card]] = {}

    async def start(self):
        today = tbilisi_now().date()
        for url in eh.day_urls(today):
            yield Request(url, callback=self.parse_day, cb_kwargs={"day": url.rsplit("/", 1)[-1]})

    def parse_day(self, response: Response, day: str) -> Iterable[Request | SourceEvent]:
        from datetime import date

        cards = eh.parse_day(response.text, date.fromisoformat(day))
        self.fetched_pages.add(response.url)
        self.crawler.stats.inc_value("kartuli/pages_ok")  # a quiet day is not a failure
        for card in cards:
            if card.tour in self.tours:
                yield eh.to_event(card, *self.tours[card.tour])
            elif card.tour in self.waiting:
                self.waiting[card.tour].append(card)
            else:
                self.waiting[card.tour] = [card]
                yield Request(eh.tour_url(card.tour), callback=self.parse_tour, cb_kwargs={"tour": card.tour}, errback=self.tour_failed)

    def parse_tour(self, response: Response, tour: str) -> Iterable[SourceEvent]:
        self.tours[tour] = eh.parse_tour(response.text)
        for card in self.waiting.pop(tour, []):
            yield eh.to_event(card, *self.tours[tour])

    def tour_failed(self, failure) -> Iterable[SourceEvent]:
        # Without its page a departure is still worth listing, without a meeting point.
        tour = failure.request.cb_kwargs["tour"]
        self.tours[tour] = (None, None)
        for card in self.waiting.pop(tour, []):
            yield eh.to_event(card, None, None)
