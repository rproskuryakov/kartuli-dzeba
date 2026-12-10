"""News watcher: finds articles about city events (the Christmas tree lighting, Tbilisoba) and stores
them as candidates for a person to turn into events.

News never becomes an event by itself: articles rarely give an exact time and venue. Each RSS item
whose title or summary mentions a keyword is saved in `news_candidates` with status 'new'; a person
completes or rejects it. Known articles are skipped, and a decision (status) is never overwritten.

    uv run python -m kartuli_ingest.news            # fetch all feeds, write to DATABASE_URL
    uv run python -m kartuli_ingest.news --dry-run  # print matches, write nothing

Georgia Today's RSS feed is broken, so it is read through its WordPress REST API instead
(`/wp-json/wp/v2/posts`, public JSON). 1tv.ge's feed and API are stale (nothing newer than mid-2026),
so its Georgian front page is parsed as HTML. So are the front pages of Interpressnews (English,
Georgian, Russian) and Business Insider Georgia (English, Georgian), which have no feed or API.
"""

from __future__ import annotations

import argparse
import json
import logging
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from html import unescape
from urllib.parse import urljoin

import psycopg

from .store import connect_with_retry, database_url

logger = logging.getLogger(__name__)

TBILISI = timezone(timedelta(hours=4))  # no DST

#: (source, page or feed URL, parser of the response body). A source can appear more than once,
#: for its language editions.
SOURCES: list[tuple[str, str, Callable[[str, bytes], list["Article"]]]] = []

#: Matched case-insensitively as whole words or phrases, in English, Georgian and Russian. Georgian
#: and Russian are inflected, so those are stems that match any ending.
KEYWORDS: list[str] = [
    "christmas tree",
    "new year village",
    "new year's village",
    "first republic square",
    "tbilisoba",
    "tbilisi city hall",
    "tbilisi festival",
    "new year programme",
    "new year program",
    "ახალწლ",  # new year
    "საახალწლ",  # of the new year
    "საშობაო",  # Christmas (adjective)
    "ნაძვის ხ",  # fir tree / Christmas tree
    "თბილისობა",
    "ახალი წლის სოფელი",
    "ნაძვист",
    "новогодн",
    "рождественск",
    "ёлк",
    "елк",
    "тбилисоба",
]

CREATE_SQL = """
    CREATE TABLE IF NOT EXISTS news_candidates (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      source text NOT NULL,
      url text NOT NULL,
      title text NOT NULL,
      summary text,
      published_at timestamptz,
      matched text[] NOT NULL DEFAULT '{}',
      status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'accepted', 'rejected')),
      duplicate_of bigint REFERENCES news_candidates (id),
      first_seen_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (source, url)
    );
    ALTER TABLE news_candidates ADD COLUMN IF NOT EXISTS duplicate_of bigint REFERENCES news_candidates (id)
"""


@dataclass(frozen=True)
class Article:
    source: str
    url: str
    title: str
    summary: str
    published_at: datetime | None


def strip_html(text: str) -> str:
    return re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", " ", text or ""))).strip()


def parse_feed(source: str, xml_text: str | bytes) -> list[Article]:
    """RSS 2.0 items. Items without a title or link are skipped; a bad date becomes None."""
    root = ET.fromstring(xml_text)
    articles = []
    for item in root.iter("item"):
        title = strip_html(item.findtext("title") or "")
        url = (item.findtext("link") or "").strip()
        if not title or not url:
            continue
        published = None
        raw_date = item.findtext("pubDate")
        if raw_date:
            try:
                published = parsedate_to_datetime(raw_date)
                if published.tzinfo is None:
                    published = published.replace(tzinfo=timezone.utc)
            except (TypeError, ValueError):
                published = None
        articles.append(Article(source, url, title, strip_html(item.findtext("description") or ""), published))
    return articles


def parse_wp_posts(source: str, body: str | bytes) -> list[Article]:
    """Posts from a WordPress REST API (`/wp-json/wp/v2/posts`). `date_gmt` is UTC; `date` is the
    site's local time with no zone, so it is not used. Posts without a title or link are skipped."""
    articles = []
    for post in json.loads(body):
        title = strip_html((post.get("title") or {}).get("rendered") or "")
        url = (post.get("link") or "").strip()
        if not title or not url:
            continue
        published = None
        if post.get("date_gmt"):
            try:
                published = datetime.fromisoformat(post["date_gmt"]).replace(tzinfo=timezone.utc)
            except ValueError:
                published = None
        summary = strip_html((post.get("excerpt") or {}).get("rendered") or "")
        articles.append(Article(source, url, title, summary, published))
    return articles


TV1_CARD = re.compile(r'<a href="(https://1tv\.ge/news/[^"]+)"[^>]*>\s*<h3[^>]*>(.*?)</h3>', re.S)
TV1_DATE = re.compile(r"<date[^>]*>\s*(\d{2}):(\d{2}), (\d{2})\.(\d{2})\.(\d{4})\s*</date>")


def parse_1tv_home(source: str, body: str | bytes) -> list[Article]:
    """News cards on the 1tv.ge front page: `<date>12:15, 09.12.2026</date>` (Tbilisi time) followed
    by a link to /news/<slug>/ wrapping an <h3> title. Cards without a date get None. A page can
    show a card twice (a carousel and a list), so each URL is kept once. No summary is available."""
    html = body.decode("utf-8", "replace") if isinstance(body, bytes) else body
    articles: dict[str, Article] = {}
    previous_end = 0
    for card in TV1_CARD.finditer(html):
        # The card's own date is the last <date> between the previous card and this one.
        dates = TV1_DATE.findall(html, previous_end, card.start())
        previous_end = card.end()
        title = strip_html(card.group(2))
        url = card.group(1)
        if not title or url in articles:
            continue
        published = None
        if dates:
            hour, minute, day, month, year = map(int, dates[-1])
            try:
                published = datetime(year, month, day, hour, minute, tzinfo=TBILISI)
            except ValueError:
                published = None
        articles[url] = Article(source, url, title, "", published)
    return list(articles.values())


IPN_CARD = re.compile(r'<a [^>]*href="(/(?:en|ka|ru)/article/[^"]+)"[^>]*>([^<]+)</a>')
IPN_DATE = re.compile(r"(\d{2})\.(\d{2})\.(\d{4}) / (\d{2}):(\d{2})")


def parse_interpressnews(source: str, body: str | bytes) -> list[Article]:
    """Article links on an Interpressnews front page (`/en/`, `/ka/`, `/ru/`). Image links have no
    text and are skipped; the same article appears in several blocks, so each URL is kept once. The
    date, `10.12.2026 / 12:37` (Tbilisi time), sits in front of the title; the newest cards say "Now"
    and get None. No summary is kept."""
    html = body.decode("utf-8", "replace") if isinstance(body, bytes) else body
    articles: dict[str, Article] = {}
    previous_end = 0
    for card in IPN_CARD.finditer(html):
        dates = IPN_DATE.findall(html, previous_end, card.start())
        previous_end = card.end()
        title = strip_html(card.group(2))
        url = urljoin("https://www.interpressnews.ge/", card.group(1))
        if not title or url in articles:
            continue
        published = None
        if dates:
            day, month, year, hour, minute = map(int, dates[-1])
            try:
                published = datetime(year, month, day, hour, minute, tzinfo=TBILISI)
            except ValueError:
                published = None
        articles[url] = Article(source, url, title, "", published)
    return list(articles.values())


BI_CARD = re.compile(r'<a class="news-preview-title"[^>]*href="([^"]+)"[^>]*>(.*?)</a>', re.S)


def parse_businessinsider(source: str, body: str | bytes) -> list[Article]:
    """Headlines on the Business Insider Georgia front page (`/?lng=eng` or `?lng=geo`). Links are
    relative (`Bussines/<slug>-45931?lng=eng`). The page shows only "2 hours ago", so there is no
    date, and no summary."""
    html = body.decode("utf-8", "replace") if isinstance(body, bytes) else body
    articles: dict[str, Article] = {}
    for card in BI_CARD.finditer(html):
        title = strip_html(card.group(2))
        url = urljoin("https://www.businessinsider.ge/", unescape(card.group(1)))
        if title and url not in articles:
            articles[url] = Article(source, url, title, "", None)
    return list(articles.values())


SOURCES.extend(
    [
        ("civil.ge", "https://civil.ge/feed", parse_feed),
        ("newsgeorgia.ge", "https://newsgeorgia.ge/feed/", parse_feed),
        ("1tv.ge", "https://1tv.ge/", parse_1tv_home),
        (
            "georgiatoday.ge",
            "https://georgiatoday.ge/wp-json/wp/v2/posts?per_page=50&_fields=link,title,date_gmt,excerpt",
            parse_wp_posts,
        ),
        ("interpressnews.ge", "https://www.interpressnews.ge/en/", parse_interpressnews),
        ("interpressnews.ge", "https://www.interpressnews.ge/ka/", parse_interpressnews),
        ("interpressnews.ge", "https://www.interpressnews.ge/ru/", parse_interpressnews),
        ("businessinsider.ge", "https://www.businessinsider.ge/?lng=eng", parse_businessinsider),
        ("businessinsider.ge", "https://www.businessinsider.ge/?lng=geo", parse_businessinsider),
    ]
)


def matched_keywords(article: Article, keywords: list[str] = KEYWORDS) -> list[str]:
    """Keywords found in the title or summary. Every keyword must start at a word start ('елк' must
    not match inside another word). Latin phrases must also end at a word end; Georgian and Russian
    keywords are stems, so any ending matches."""
    haystack = f"{article.title} {article.summary}".lower()
    found = []
    for keyword in keywords:
        end = r"(?!\w)" if keyword.isascii() else ""
        if re.search(rf"(?<!\w){re.escape(keyword)}{end}", haystack):
            found.append(keyword)
    return found


def save_candidates(conn: psycopg.Connection, candidates: list[tuple[Article, list[str]]]) -> int:
    """Inserts new articles and returns how many were new. Known ones are left exactly as they are."""
    new = 0
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(CREATE_SQL)
        for article, matched in candidates:
            cur.execute(
                "INSERT INTO news_candidates (source, url, title, summary, published_at, matched) "
                "VALUES (%s, %s, %s, %s, %s, %s) ON CONFLICT (source, url) DO NOTHING",
                (article.source, article.url, article.title, article.summary, article.published_at, matched),
            )
            new += cur.rowcount
    return new


# --- duplicates -------------------------------------------------------------------------------

#: Month stems in English, Russian and Georgian, to read "13 декабря", "December 13", "13 დეკემბერს".
MONTH_STEMS: dict[int, tuple[str, ...]] = {
    1: ("january", "jan", "январ", "იანვარ"),
    2: ("february", "feb", "феврал", "თებერვალ"),
    3: ("march", "mar", "март", "მარტ"),
    4: ("april", "apr", "апрел", "აპრილ"),
    5: ("may", "ма[яй]", "მაის"),
    6: ("june", "jun", "июн", "ივნის"),
    7: ("july", "jul", "июл", "ივლის"),
    8: ("august", "aug", "август", "აგვისტო"),
    9: ("september", "sep", "сентябр", "სექტემბერ"),
    10: ("october", "oct", "октябр", "ოქტომბერ"),
    11: ("november", "nov", "ноябр", "ნოემბერ"),
    12: ("december", "dec", "декабр", "დეკემბერ"),
}
MONTH_PATTERN = "|".join(f"(?P<m{n}>{'|'.join(stems)})" for n, stems in MONTH_STEMS.items())
DATE_MENTION = re.compile(
    rf"(?<!\d)(?P<d1>\d{{1,2}})(?:st|nd|rd|th)?\s+(?:{MONTH_PATTERN})\w*|(?:{MONTH_PATTERN.replace('?P<m', '?P<n')})\w*\.?\s+(?P<d2>\d{{1,2}})(?!\d)",
    re.I,
)
#: Two articles about one story are published within this many days of each other.
DUPLICATE_WINDOW_DAYS = 3
TITLE_SIMILARITY = 0.5


def mentioned_dates(text: str) -> set[tuple[int, int]]:
    """(month, day) pairs written out in `text`: "13 декабря", "December 13", "13 დეკემბერს"."""
    found = set()
    for m in DATE_MENTION.finditer(text.lower()):
        day = int(m.group("d1") or m.group("d2"))
        for n in MONTH_STEMS:
            if m.group(f"m{n}") or m.group(f"n{n}"):
                if 1 <= day <= 31:
                    found.add((n, day))
    return found


def title_words(title: str) -> set[str]:
    return {w for w in re.findall(r"\w+", title.lower()) if len(w) >= 4}


def same_story(a: Article, b: Article) -> bool:
    """True when two articles probably report the same event. Either the titles share at least half
    of their words (the same outlet or language), or both name the same calendar date, which is how
    a Russian and an English article about one tree lighting find each other. Articles more than
    DUPLICATE_WINDOW_DAYS apart are never the same story. Heuristic: a person reviews the result."""
    if a.published_at and b.published_at:
        if abs(a.published_at - b.published_at) > timedelta(days=DUPLICATE_WINDOW_DAYS):
            return False
    wa, wb = title_words(a.title), title_words(b.title)
    if wa and wb and len(wa & wb) / min(len(wa), len(wb)) >= TITLE_SIMILARITY:
        return True
    return bool(mentioned_dates(f"{a.title} {a.summary}") & mentioned_dates(f"{b.title} {b.summary}"))


def duplicate_groups(items: list[tuple[int, Article]]) -> dict[int, int]:
    """Maps each id that repeats an earlier story to the lowest id of its group. Ids that stand
    alone, or are the first of their group, are absent."""
    parent = {i: i for i, _ in items}

    def root(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for n, (i, a) in enumerate(items):
        for j, b in items[n + 1 :]:
            if same_story(a, b):
                ri, rj = root(i), root(j)
                parent[max(ri, rj)] = min(ri, rj)
    return {i: root(i) for i, _ in items if root(i) != i}


def mark_duplicates(conn: psycopg.Connection) -> int:
    """Sets `duplicate_of` on candidates that repeat an earlier one (recomputed over the last 30
    days, so it also fixes earlier marks) and returns how many are marked."""
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            "SELECT id, source, url, title, coalesce(summary, ''), published_at FROM news_candidates "
            "WHERE first_seen_at > now() - interval '30 days' ORDER BY id"
        )
        items = [(r[0], Article(r[1], r[2], r[3], r[4], r[5])) for r in cur.fetchall()]
        groups = duplicate_groups(items)
        cur.execute(
            "UPDATE news_candidates SET duplicate_of = NULL WHERE duplicate_of IS NOT NULL "
            "AND first_seen_at > now() - interval '30 days'"
        )
        for dup, canonical in groups.items():
            cur.execute("UPDATE news_candidates SET duplicate_of = %s WHERE id = %s", (canonical, dup))
    return len(groups)


def fetch(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": "kartuli-dzeba-news-watcher"})
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.read()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--dry-run", action="store_true", help="print matches, write nothing")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(message)s")

    candidates: list[tuple[Article, list[str]]] = []
    failed = 0
    for source, url, parse in SOURCES:
        try:
            articles = parse(source, fetch(url))
        except Exception as err:  # one broken feed must not stop the others
            logger.error("%s: %s", url, err)
            failed += 1
            continue
        hits = [(a, m) for a in articles if (m := matched_keywords(a))]
        logger.info("%s: %d articles, %d match", url, len(articles), len(hits))
        candidates.extend(hits)

    if args.dry_run:
        for article, matched in candidates:
            print(f"[{article.source}] {article.title}\n  {article.url}\n  matched: {', '.join(matched)}")
    elif candidates:
        with connect_with_retry(database_url()) as conn:
            logger.info("%d new candidates", save_candidates(conn, candidates))
            logger.info("%d marked as duplicates", mark_duplicates(conn))
    return 1 if failed == len(SOURCES) else 0


if __name__ == "__main__":
    sys.exit(main())
