"""Feed parsing and keyword matching; the database test runs only when DATABASE_URL is set."""

from datetime import datetime, timezone

import pytest

from kartuli_ingest.news import Article, Sanity, matched_keywords, parse_feed, save_candidates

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


class FakeSanity(Sanity):
    """An in-memory dataset behind the same two calls. `query` returns every stored document, which
    is all these tests need; the GROQ text is not interpreted."""

    def __init__(self):
        super().__init__("TOKEN", send=lambda request: None)
        self.docs: dict[str, dict] = {}
        self.mutations: list[dict] = []

    def query(self, groq):
        return [dict(d, _createdAt=f"2026-12-{n:02d}T00:00:00Z") for n, d in enumerate(self.docs.values(), start=1)]

    def mutate(self, mutations):
        self.mutations.extend(mutations)
        for m in mutations:
            if "createIfNotExists" in m:
                self.docs.setdefault(m["createIfNotExists"]["_id"], m["createIfNotExists"])
            else:
                patch = m["patch"]
                doc = self.docs[patch["id"]]
                doc.update(patch.get("set", {}))
                for key in patch.get("unset", []):
                    doc.pop(key, None)


def test_save_candidates_makes_featured_drafts_and_skips_known_ones():
    sanity = FakeSanity()
    a = Article("test.example", "https://test.example/1", "Tree", "On the square.", datetime(2026, 12, 9, 8, tzinfo=timezone.utc))
    assert save_candidates(sanity, [(a, ["christmas tree"]), (a, ["christmas tree"])]) == 1  # twice in one run
    (draft,) = sanity.docs.values()
    assert draft["_id"].startswith("drafts.news-") and draft["_type"] == "event"
    assert draft["placement"] == "featured" and draft["title"] == "Tree"
    assert draft["newsUrl"] == a.url and draft["newsSource"] == "test.example"
    assert draft["description"] == "On the square." and draft["newsPublishedAt"] == "2026-12-09T08:00:00Z"
    assert "start" not in draft and "venue" not in draft

    # A person edits the draft, then publishes it (the draft disappears): neither is overwritten or made again.
    draft["title"] = "Edited"
    assert save_candidates(sanity, [(a, ["christmas tree"])]) == 0
    assert draft["title"] == "Edited"
    sanity.docs[draft["_id"].removeprefix("drafts.")] = sanity.docs.pop(draft["_id"])
    assert save_candidates(sanity, [(a, ["christmas tree"])]) == 0
    assert len(sanity.docs) == 1


def test_from_env_needs_the_token(monkeypatch):
    from kartuli_ingest.news import SanityError

    monkeypatch.delenv("SANITY_WRITE_TOKEN", raising=False)
    with pytest.raises(SanityError):
        Sanity.from_env()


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


def story(title, day=9, summary="", source="x"):
    return Article(source, f"https://{source}/{title}", title, summary, datetime(2026, 12, day, 12, tzinfo=timezone.utc))


def test_mentioned_dates_in_three_languages():
    from kartuli_ingest.news import mentioned_dates

    assert mentioned_dates("зажгут 13 декабря на площади") == {(12, 13)}
    assert mentioned_dates("lit on December 13 under a slogan") == {(12, 13)}
    assert mentioned_dates("13th of nothing, May 5 and 3 დეკემბერს") == {(5, 5), (12, 3)}
    assert mentioned_dates("It cost 13 dollars in 2026") == set()


def test_same_story_across_languages_by_date_and_within_a_language_by_title():
    from kartuli_ingest.news import same_story

    ru = story("Главную ёлку зажгут 13 декабря")
    en = story("Tbilisi to light main Christmas tree on December 13")
    assert same_story(ru, en)
    assert same_story(story("Tbilisi lights the main Christmas tree tonight"), story("Main Christmas tree lights up in Tbilisi tonight"))
    assert not same_story(ru, story("TBC loan promo for the New Year"))
    assert not same_story(ru, story("Главную ёлку зажгут 13 декабря", day=20))  # too far apart


def test_duplicate_groups_point_to_the_lowest_id():
    from kartuli_ingest.news import duplicate_groups

    items = [
        (4, story("Главную ёлку зажгут 13 декабря")),
        (7, story("Tree lighting on December 13")),
        (9, story("Ёлка на площади: 13 декабря")),
        (11, story("Unrelated road closure")),
    ]
    assert duplicate_groups(items) == {7: 4, 9: 4}


def test_mark_duplicates_in_sanity_sets_and_clears_the_link():
    from kartuli_ingest.news import mark_duplicates

    sanity = FakeSanity()
    articles = [
        story("Фестиваль зажжётся 27 июня", day=20, source="dup-test-a"),
        story("Festival opens on June 27", day=20, source="dup-test-b"),
        story("Unrelated road closure", day=20, source="dup-test-c"),
    ]
    save_candidates(sanity, [(a, ["x"]) for a in articles])
    assert mark_duplicates(sanity) == 1
    marks = [d.get("duplicateOfUrl") for d in sanity.docs.values()]
    assert marks == [None, articles[0].url, None]
    assert mark_duplicates(sanity) == 1
    assert len([m for m in sanity.mutations if "patch" in m]) == 1  # nothing changed the second time


def test_parse_gemini_groups_ignores_unknown_and_repeated_ids():
    from kartuli_ingest.news import GeminiError, parse_gemini_groups

    answer = {"groups": [{"ids": [9, 4, 7, 99]}, {"ids": [7, 11]}, {"ids": [11]}, {"ids": "x"}]}
    # 99 is unknown; 7 already belongs to the first group, which leaves 11 alone.
    assert parse_gemini_groups(answer, {4, 7, 9, 11}) == {7: 4, 9: 4}
    with pytest.raises(GeminiError):
        parse_gemini_groups({"nope": 1}, {1})


def test_gemini_duplicate_groups_sends_titles_and_never_leaks_the_key():
    import json as _json

    from kartuli_ingest.news import GeminiError, gemini_duplicate_groups

    items = [(1, story("Главную ёлку зажгут 13 декабря")), (2, story("Tree lighting on December 13"))]
    seen = {}

    def ok(request):
        seen["body"] = _json.loads(request.data)
        seen["key"] = request.get_header("X-goog-api-key")
        return {"candidates": [{"content": {"parts": [{"text": '{"groups": [{"ids": [1, 2]}]}'}]}}]}

    assert gemini_duplicate_groups(items, "SECRET", fetch_json=ok) == {2: 1}
    assert seen["key"] == "SECRET"
    assert "Tree lighting" in seen["body"]["contents"][0]["parts"][0]["text"]

    def broken(request):
        raise OSError(f"cannot reach {request.full_url} with {request.get_header('X-goog-api-key')}")

    with pytest.raises(GeminiError) as err:
        gemini_duplicate_groups(items, "SECRET", fetch_json=broken)
    assert "SECRET" not in str(err.value)
