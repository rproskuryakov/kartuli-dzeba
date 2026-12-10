"""Feed parsing and keyword matching; the database test runs only when DATABASE_URL is set."""

import os

import psycopg
import pytest

from kartuli_ingest.news import Article, matched_keywords, parse_feed, save_candidates

FEED = """<?xml version="1.0"?><rss version="2.0"><channel>
<item><title>Tbilisi lights main Christmas tree</title><link>https://example.org/a</link>
<pubDate>Fri, 12 Dec 2025 18:00:00 +0000</pubDate>
<description>&lt;p&gt;On &lt;b&gt;First Republic Square&lt;/b&gt; tonight.&lt;/p&gt;</description></item>
<item><title>No link here</title></item>
<item><title>Budget debate</title><link>https://example.org/b</link><pubDate>garbage</pubDate></item>
</channel></rss>"""


def test_parse_feed_strips_html_and_skips_incomplete_items():
    articles = parse_feed("example.org", FEED)
    assert [a.url for a in articles] == ["https://example.org/a", "https://example.org/b"]
    assert articles[0].summary == "On First Republic Square tonight."
    assert articles[0].published_at.year == 2025
    assert articles[1].published_at is None


def article(title, summary=""):
    return Article("example.org", "https://example.org/x", title, summary, None)


def test_keywords_match_english_phrases_on_word_boundaries():
    assert "christmas tree" in matched_keywords(article("Lighting of the Christmas Tree"))
    assert matched_keywords(article("A tree fell"), ["christmas tree"]) == []
    assert matched_keywords(article("Pretbilisoba"), ["tbilisoba"]) == []


def test_keywords_match_georgian_and_russian_stems():
    assert matched_keywords(article("თბილისობა 2026"))
    assert matched_keywords(article("Открытие новогодней ёлки в Тбилиси"))
    assert matched_keywords(article("Budget debate")) == []


@pytest.mark.skipif(not os.environ.get("DATABASE_URL"), reason="DATABASE_URL not set")
def test_save_candidates_skips_known_and_keeps_decisions():
    with psycopg.connect(os.environ["DATABASE_URL"]) as conn:
        conn.autocommit = False
        a = Article("test.example", "https://test.example/1", "Tree", "", None)
        assert save_candidates(conn, [(a, ["christmas tree"])]) == 1
        with conn.cursor() as cur:
            cur.execute("UPDATE news_candidates SET status = 'accepted' WHERE url = %s", (a.url,))
        assert save_candidates(conn, [(a, ["christmas tree"])]) == 0
        with conn.cursor() as cur:
            cur.execute("SELECT status FROM news_candidates WHERE url = %s", (a.url,))
            assert cur.fetchone()[0] == "accepted"
        conn.rollback()


def test_russian_stem_must_start_a_word():
    assert matched_keywords(article("Строительство объездной дороги стоимостью 143 млн")) == []
    assert matched_keywords(article("Главную елку зажгут"))


WP_POSTS = """[
 {"link": "https://georgiatoday.ge/tree/", "date_gmt": "2026-12-10T11:35:30",
  "title": {"rendered": "Tbilisi&#8217;s Christmas tree to be lit"},
  "excerpt": {"rendered": "<p>On First Republic Square [&hellip;]</p>\\n"}},
 {"link": "https://georgiatoday.ge/no-title/", "title": {"rendered": ""}},
 {"link": "https://georgiatoday.ge/odd/", "date_gmt": "nonsense", "title": {"rendered": "Odd"}}
]"""


def test_parse_wp_posts():
    from kartuli_ingest.news import parse_wp_posts

    articles = parse_wp_posts("georgiatoday.ge", WP_POSTS)
    assert [a.url for a in articles] == ["https://georgiatoday.ge/tree/", "https://georgiatoday.ge/odd/"]
    assert articles[0].title == "Tbilisi’s Christmas tree to be lit"
    assert articles[0].published_at.isoformat() == "2026-12-10T11:35:30+00:00"
    assert "christmas tree" in matched_keywords(articles[0])
    assert articles[1].published_at is None


TV1_HOME = """
<div><a href="https://1tv.ge/news/a-b/" class="contents"><img alt="x"></a>
<date class="x">12:15, 09.12.2026</date>
<a href="https://1tv.ge/news/a-b/" target="_self" class="contents">
  <h3 class="t">თბილისში მთავარი საშობაო ნაძვის ხე აინთება</h3></a></div>
<div><date>10:00, 08.12.2026</date><a href="https://1tv.ge/news/c-d/"><h3>Tbilisoba &amp; more</h3></a></div>
<div><a href="https://1tv.ge/news/e-f/"><h3>No date on this card</h3></a></div>
<div><a href="https://1tv.ge/news/a-b/"><h3>Duplicate of the first</h3></a></div>
<a href="https://1tv.ge/show/x/"><h3>Not news</h3></a>
"""


def test_parse_1tv_home():
    from kartuli_ingest.news import parse_1tv_home

    articles = parse_1tv_home("1tv.ge", TV1_HOME.encode())
    assert [a.url for a in articles] == [
        "https://1tv.ge/news/a-b/",
        "https://1tv.ge/news/c-d/",
        "https://1tv.ge/news/e-f/",
    ]
    assert articles[0].published_at.isoformat() == "2026-12-09T12:15:00+04:00"
    assert articles[1].title == "Tbilisoba & more"
    assert articles[2].published_at is None  # its date must not leak in from the card before it
    assert matched_keywords(articles[0]) == ["საშობაო", "ნაძვის ხ"]


IPN_HOME = """
<div><a tabindex="-1" href="/en/article/1-tree/"><img alt="x"/></a></div>
<div class="date">Now</div><h3><a href="/en/article/1-tree/">Main Christmas tree to be lit</a></h3>
<div class="date">10.12.2026 / 12:25</div><h3><a tabindex="-1" href="/en/article/2-other/">Other &amp; news</a></h3>
<h3><a href="/en/article/3-nodate/">Card after a dated one</a></h3>
<h3><a href="/en/article/1-tree/">Same article again</a></h3>
"""


def test_parse_interpressnews():
    from kartuli_ingest.news import parse_interpressnews

    articles = parse_interpressnews("interpressnews.ge", IPN_HOME)
    assert [a.url for a in articles] == [
        "https://www.interpressnews.ge/en/article/1-tree/",
        "https://www.interpressnews.ge/en/article/2-other/",
        "https://www.interpressnews.ge/en/article/3-nodate/",
    ]
    assert articles[0].title == "Main Christmas tree to be lit" and articles[0].published_at is None
    assert articles[1].title == "Other & news"
    assert articles[1].published_at.isoformat() == "2026-12-10T12:25:00+04:00"
    assert articles[2].published_at is None
    assert matched_keywords(articles[0]) == ["christmas tree"]


BI_HOME = """
<a class="news-preview-title" target="_blank" href="Bussines/tree-lit-45931?lng=eng">Tree lit
 on <b>Rustaveli</b></a>
<a class="news-preview-title" target="_blank" href="Tourism/x-45932?lng=eng&amp;a=1">Second</a>
<a class="news-preview-title" target="_blank" href="Bussines/tree-lit-45931?lng=eng">Duplicate</a>
"""


def test_parse_businessinsider():
    from kartuli_ingest.news import parse_businessinsider

    articles = parse_businessinsider("businessinsider.ge", BI_HOME)
    assert [a.url for a in articles] == [
        "https://www.businessinsider.ge/Bussines/tree-lit-45931?lng=eng",
        "https://www.businessinsider.ge/Tourism/x-45932?lng=eng&a=1",
    ]
    assert articles[0].title == "Tree lit on Rustaveli"
    assert articles[0].published_at is None
