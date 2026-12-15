from datetime import datetime, timedelta, timezone

from kartuli_ingest.autopublish import Decision, Draft, Listed, decide, decide_twice, load_drafts, page_text, publish

TBILISI = timezone(timedelta(hours=4))
NOW = datetime(2026, 12, 15, 12, 0, tzinfo=TBILISI)
ARTICLE = "The New Year gala concert will be held on Freedom Square on 31 December at 22:00."


def news(**over):
    doc = {"_id": "drafts.news-abc", "_type": "event", "title": "Gala concert", "newsUrl": "https://x.test/a",
           "newsSource": "x.test", "placement": "featured"}
    return Draft(doc | over, ARTICLE)


def tg(**over):
    doc = {"_id": "drafts.tg-abc", "_type": "event", "title": "Jazz night", "venue": "Cafe Leila",
           "start": "2026-12-20T16:00:00Z", "priceGel": 30, "categories": ["music"], "newsUrl": "https://t.me/c/1"}
    return Draft(doc | over)


GOOD = {
    "verdict": "publish", "confidence": "high", "reason": "ok", "title": "New Year gala concert",
    "start": "2026-12-31T22:00", "all_day": False, "venue": "Freedom Square", "categories": ["music"],
    "district": None, "price_gel": 0, "description": "A gala concert.",
    "evidence": "held on Freedom Square on 31 December at 22:00",
}


def test_a_complete_news_draft_is_published_as_a_main_list_event_under_its_plain_id():
    d = decide(news(), GOOD, NOW)
    assert d.publish and d.reasons == []
    assert d.doc["_id"] == "news-abc" and d.doc["placement"] == "main"
    assert d.doc["start"] == "2026-12-31T18:00:00Z" and d.doc["venue"] == "Freedom Square"
    assert "priceGel" not in d.doc and d.doc["newsUrl"] == "https://x.test/a"


def test_a_quote_that_is_not_in_the_article_keeps_it_a_draft():
    d = decide(news(), GOOD | {"evidence": "at the Opera House on 30 December"}, NOW)
    assert not d.publish and "the supporting quote is not in the article" in d.reasons


def test_missing_or_doubtful_fields_keep_it_a_draft():
    for change, reason in [
        ({"verdict": "review"}, "Gemini says review"),
        ({"confidence": "medium"}, "confidence is medium"),
        ({"venue": None}, "no venue"),
        ({"categories": []}, "no category"),
        ({"start": None}, "no start"),
        ({"start": "2026-12-10T20:00"}, "already over"),
        ({"start": "2028-01-01T20:00"}, "more than a year away"),
        ({"evidence": None}, "no supporting quote"),
    ]:
        d = decide(news(), GOOD | change, NOW)
        assert not d.publish and any(reason in r for r in d.reasons), change


def test_a_story_marked_as_a_repeat_is_not_published():
    d = decide(news(duplicateOfUrl="https://x.test/earlier"), GOOD, NOW)
    assert not d.publish and "marked as a repeat of an earlier article" in d.reasons


def test_an_event_already_listed_that_day_is_not_published_again():
    listed = [Listed(datetime(2026, 12, 31, 21, 0, tzinfo=TBILISI), "Gala Concert at Freedom Square")]
    d = decide(news(), GOOD, NOW, listed)
    assert not d.publish and "already listed" in d.reasons[0]
    far = [Listed(datetime(2027, 1, 5, 21, 0, tzinfo=TBILISI), "Gala Concert at Freedom Square")]
    assert decide(news(), GOOD, NOW, far).publish


def test_a_telegram_draft_keeps_its_own_fields_and_needs_no_quote():
    d = decide(tg(), {"verdict": "publish", "confidence": "high", "reason": "ok", "all_day": False, "categories": ["music"]}, NOW)
    assert d.publish and d.doc["_id"] == "tg-abc" and d.doc["start"] == "2026-12-20T16:00:00Z"
    assert d.doc["title"] == "Jazz night" and d.doc["venue"] == "Cafe Leila" and d.doc["priceGel"] == 30


def test_an_all_day_event_is_stored_at_noon_of_its_day():
    d = decide(news(), GOOD | {"all_day": True, "start": "2026-12-31T12:00"}, NOW)
    assert d.publish and d.doc["allDay"] is True and d.doc["start"] == "2026-12-31T08:00:00Z"


def test_page_text_drops_scripts_and_tags():
    assert page_text("<html><script>var a=1</script><body><p>Hello&nbsp;<b>world</b></p></body>") == "Hello world"


def test_publishing_replaces_the_draft_and_leaves_the_others():
    sent = []

    class Fake:
        def mutate(self, mutations):
            sent.extend(mutations)

    ok = Decision(True, [], {"_id": "news-abc", "_type": "event"})
    no = Decision(False, ["no venue"])
    assert publish(Fake(), [(news(), ok), (tg(), no)]) == 1
    assert sent == [{"createOrReplace": {"_id": "news-abc", "_type": "event"}}, {"delete": {"id": "drafts.news-abc"}}]


def test_a_draft_with_a_published_twin_is_not_loaded():
    class Fake:
        def query(self, groq):
            if "path" in groq:
                return [{"_id": "tg-1"}]
            return [{"_id": "drafts.tg-1"}, {"_id": "drafts.tg-2"}]

    assert [d.id for d in load_drafts(Fake())] == ["drafts.tg-2"]


def test_a_title_in_another_language_is_caught_by_the_same_hour_and_price():
    listed = [Listed(datetime(2026, 12, 20, 20, 0, tzinfo=TBILISI), "Andres Gabetta - Vivaldi", "Philharmonic Hall", 60)]
    answer = {"verdict": "publish", "confidence": "high", "reason": "ok", "all_day": False, "categories": ["music"]}
    same_hour = tg(title="Андрес Габетта", start="2026-12-20T16:00:00Z", priceGel=60)
    d = decide(same_hour, answer, NOW, listed)
    assert not d.publish and "already listed" in d.reasons[0]
    assert decide(tg(priceGel=25), answer, NOW, listed).publish  # another price: a different event
    assert decide(tg(start="2026-12-20T10:00:00Z", priceGel=60), answer, NOW, listed).publish  # another hour


def test_a_news_time_the_article_never_gives_becomes_an_all_day_event():
    d = decide(news(), GOOD | {"start": "2026-12-31T23:00", "evidence": "held on Freedom Square on 31 December"}, NOW)
    assert d.publish and d.doc["allDay"] is True and d.doc["start"] == "2026-12-31T08:00:00Z"


def test_a_draft_is_published_only_if_every_reading_passes_and_they_agree():
    assert decide_twice(news(), [GOOD, GOOD], NOW, []).publish
    assert not decide_twice(news(), [GOOD, GOOD | {"verdict": "review"}], NOW, []).publish
    other_place = GOOD | {"venue": "Rustaveli Avenue"}
    assert "differ" in decide_twice(news(), [GOOD, other_place], NOW, []).reasons[0]


def test_a_news_price_is_kept_only_when_the_article_says_it_is_free():
    free = Draft(news().doc, ARTICLE + " Entry is free.")
    assert decide(free, GOOD, NOW).doc["priceGel"] == 0
    assert "priceGel" not in decide(news(), GOOD | {"price_gel": 30}, NOW).doc
