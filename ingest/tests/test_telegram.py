"""Roundup parsing and draft creation, on invented posts (no network)."""

from datetime import date, datetime, timedelta, timezone

import pytest

from kartuli_ingest.news import Sanity
from kartuli_ingest.telegram import (
    Post,
    doc_id,
    event_draft,
    in_tbilisi_item,
    is_roundup,
    parse_channel_page,
    parse_roundup,
    read_channel,
    save_items,
    split_title_venue,
)

TBILISI = timezone(timedelta(hours=4))
POSTED = datetime(2026, 12, 11, 19, 0, tzinfo=TBILISI)
TODAY = date(2026, 12, 11)

ROUNDUP = """WEEKEND EVENTS | 12 DEC - 13 DEC

12.12 | 18:00
Quiz night  —  Example Bar
20 GEL

12.12 | 19:30
Jazz — blues evening  —  Example Club
от 25 GEL

12 - 13.12 | 10:00
Painting exhibition  —  Example Gallery
FREE

13.12 | 21:00
Open mic  —  Batumi Pub
FREE

13.12 | 20:00
Mystery show
"""


def post(text, post_id=1):
    return Post("examplechannel", post_id, POSTED, text)


def test_items_have_start_venue_and_lowest_price():
    items = parse_roundup(post(ROUNDUP), TODAY)
    assert [i.title for i in items] == [
        "Quiz night", "Jazz — blues evening", "Painting exhibition", "Open mic", "Mystery show",
    ]
    quiz, jazz, expo, _, mystery = items
    assert quiz.start == datetime(2026, 12, 12, 18, 0, tzinfo=TBILISI)
    assert (quiz.venue, quiz.price_gel) == ("Example Bar", 20)
    assert (jazz.venue, jazz.price_gel) == ("Example Club", 25)
    assert expo.price_gel == 0
    assert (mystery.venue, mystery.price_gel) == ("", None)  # no venue, no price: still kept


def test_a_multi_day_item_that_has_begun_moves_to_today_and_one_that_ended_is_dropped():
    items = parse_roundup(post(ROUNDUP), date(2026, 12, 13))
    expo = next(i for i in items if i.title == "Painting exhibition")
    assert expo.start.date() == date(2026, 12, 13)
    assert all(i.title != "Quiz night" for i in items)  # 12.12 is over


def test_the_year_follows_the_post_across_new_year():
    january = Post("c", 1, datetime(2026, 12, 30, 12, 0, tzinfo=TBILISI), "WEEK EVENTS | 1 JAN\n\n02.01 | 20:00\nShow — Hall\n")
    [item] = parse_roundup(january, date(2026, 12, 30))
    assert item.start.year == 2027


def test_other_posts_are_not_roundups():
    ad = post("Open a deposit today\n\n12.12 | 18:00\nNot an event — Bank")
    assert not is_roundup(ad)
    assert parse_roundup(ad, TODAY) == []


def test_items_in_other_cities_are_filtered_and_unknown_ones_stay():
    items = {i.title: i for i in parse_roundup(post(ROUNDUP), TODAY)}
    assert not in_tbilisi_item(items["Open mic"])
    assert in_tbilisi_item(items["Quiz night"])
    assert in_tbilisi_item(items["Mystery show"])


def test_split_uses_the_last_dash():
    assert split_title_venue("A — B  —  C") == ("A — B", "C")
    assert split_title_venue("Only a title") == ("Only a title", "")


CHANNEL_PAGE = """
<div class="tgme_widget_message_wrap"><div class="tgme_widget_message" data-post="examplechannel/10">
<div class="tgme_widget_message_text js-message_text" dir="auto">WEEKEND EVENTS | 12 DEC<br/><br/>12.12 | 18:00<br/>Quiz &amp; fun  —  Bar<br/>20 GEL</div>
<a class="tgme_widget_message_date"><time datetime="2026-12-11T15:00:00+00:00" class="time"></time></a></div></div>
<div class="tgme_widget_message_wrap"><div class="tgme_widget_message" data-post="examplechannel/11">
<a class="tgme_widget_message_photo_wrap"></a>
<a class="tgme_widget_message_date"><time datetime="2026-12-11T16:00:00+00:00"></time></a></div></div>
"""


def test_channel_page_gives_text_posts_only():
    posts = parse_channel_page(CHANNEL_PAGE)
    assert [p.post_id for p in posts] == [10]
    [item] = parse_roundup(posts[0], TODAY)
    assert item.title == "Quiz & fun"
    assert posts[0].url == "https://t.me/examplechannel/10"


def test_read_channel_pages_back_from_the_oldest_post_seen():
    urls = []

    def get(url):
        urls.append(url)
        return CHANNEL_PAGE if len(urls) == 1 else ""

    assert len(read_channel("examplechannel", pages=3, get=get)) == 1
    assert urls == ["https://t.me/s/examplechannel", "https://t.me/s/examplechannel?before=10"]


def test_draft_has_start_in_utc_and_no_empty_venue():
    quiz, *_, mystery = parse_roundup(post(ROUNDUP), TODAY)
    draft = event_draft(quiz)
    assert draft["_id"].startswith("drafts.tg-")
    assert draft["start"] == "2026-12-12T14:00:00Z"
    assert draft["priceGel"] == 20 and draft["placement"] == "main"
    assert "venue" not in event_draft(mystery) and "priceGel" not in event_draft(mystery)


def test_the_same_event_in_another_post_has_the_same_id():
    a = parse_roundup(post(ROUNDUP, 1), TODAY)[0]
    b = parse_roundup(post(ROUNDUP, 2), TODAY)[0]
    assert doc_id(a) == doc_id(b)


def test_save_items_skips_known_drafts():
    items = parse_roundup(post(ROUNDUP), TODAY)[:2]
    sent = []

    def send(request):
        if request.data is None:
            return {"result": [{"_id": f"drafts.{doc_id(items[0])}"}]}
        sent.append(request.data)
        return {}

    assert save_items(Sanity("token", send=send), items) == 1
    assert doc_id(items[1]).encode() in sent[0] and doc_id(items[0]).encode() not in sent[0]


# --- Gemini ---------------------------------------------------------------------------------------

from kartuli_ingest.news import GeminiError  # noqa: E402
from kartuli_ingest.telegram import Guess, gemini_guesses, parse_guesses  # noqa: E402


def test_guesses_keep_only_known_vocabulary():
    answer = {
        "items": [
            {"id": 0, "categories": ["comedy", "made-up", "comedy"], "district": "Vera", "city": "tbilisi", "venue": None},
            {"id": 1, "categories": ["music"], "district": "Atlantis", "city": "nonsense", "venue": "  "},
            {"id": 7, "categories": ["music"], "district": None, "city": "tbilisi", "venue": None},  # no such item
            {"id": 0, "categories": ["film"], "district": None, "city": "tbilisi", "venue": None},  # repeated id
        ]
    }
    guesses = parse_guesses(answer, {0, 1})
    assert guesses[0] == Guess(["comedy"], "Vera", "tbilisi", None)
    assert guesses[1] == Guess(["music"], None, "unknown", None)
    assert set(guesses) == {0, 1}


def test_a_malformed_answer_raises():
    import pytest

    with pytest.raises(GeminiError):
        parse_guesses({"nope": []}, {0})


def reply(answer):
    import json

    return {"candidates": [{"content": {"parts": [{"text": json.dumps(answer)}]}}]}


def test_gemini_failure_never_leaks_the_key():
    import pytest

    item = parse_roundup(post(ROUNDUP), TODAY)[0]

    def boom(request):
        raise OSError("secret-key in headers")

    with pytest.raises(GeminiError) as err:
        gemini_guesses([item], "secret-key", fetch_json=boom)
    assert "secret-key" not in str(err.value)


def test_drafts_take_gemini_fields_and_skip_other_cities():
    items = parse_roundup(post(ROUNDUP), TODAY)
    seen = []

    def send(request):
        if request.data is None:
            return {"result": []}
        seen.append(request.data)
        return {}

    def fake_gemini(request):
        import json

        sent = json.loads(request.data)["contents"][0]["parts"][0]["text"]
        assert "Quiz night" in sent
        return reply({"items": [
            {"id": 0, "categories": ["nightlife"], "district": "Vera", "city": "tbilisi", "venue": None},
            {"id": 3, "categories": ["comedy"], "district": None, "city": "elsewhere", "venue": None},
            {"id": 4, "categories": ["art"], "district": None, "city": "unknown", "venue": "Mystery Hall"},
        ]})

    import kartuli_ingest.telegram as telegram

    original = telegram.gemini_guesses
    telegram.gemini_guesses = lambda items, key, **kw: original(items, key, fetch_json=fake_gemini)
    try:
        made = telegram.save_items(Sanity("token", send=send), items, "key")
    finally:
        telegram.gemini_guesses = original
    import json

    docs = [m["createIfNotExists"] for m in json.loads(seen[0])["mutations"]]
    assert made == len(docs) == 4  # the item Gemini placed elsewhere is not saved
    by_title = {d["title"]: d for d in docs}
    assert by_title["Quiz night"]["categories"] == ["nightlife"] and by_title["Quiz night"]["district"] == "Vera"
    assert "Open mic" not in by_title
    assert by_title["Mystery show"]["venue"] == "Mystery Hall"


# --- crawled duplicates ---------------------------------------------------------------------------

from kartuli_ingest.telegram import is_crawled_duplicate  # noqa: E402


def crawled(title, venue, hour, minute=0):
    return ([title, None, None], [venue, None, None], datetime(2026, 12, 12, hour, minute, tzinfo=TBILISI))


def item_at(title, venue, hour, minute=0):
    text = f"WEEK EVENTS | 12 DEC\n\n12.12 | {hour:02d}:{minute:02d}\n{title}  —  {venue}\n"
    return parse_roundup(post(text), TODAY)[0]


def test_same_start_and_a_shared_venue_word_is_a_duplicate():
    assert is_crawled_duplicate(item_at("Reso quintet", "Jazz Club 1984", 22), [crawled("Reso quintet", "1984 Jazz Club", 22)])


def test_a_shared_title_word_counts_when_the_venue_is_spelt_differently():
    assert is_crawled_duplicate(item_at("D’MASELLE", "Терраса на Орбелиани", 23), [crawled("D’MASELLE returns!", "Terrace Orbeliani", 23)])


def test_generic_words_and_far_apart_starts_are_not_duplicates():
    mine = item_at("Quiz night", "Example Club", 21)
    assert not is_crawled_duplicate(mine, [crawled("Gala", "Other Club", 21)])  # only "club" in common
    assert not is_crawled_duplicate(mine, [crawled("Quiz night", "Example Club", 18)])  # same words, hours apart
    assert is_crawled_duplicate(mine, [crawled("Quiz night", "Example Club", 21, 30)])


# --- free-text channels read by Gemini --------------------------------------------------------------

from kartuli_ingest.telegram import gemini_post_events, parse_post_events, recent_posts  # noqa: E402


def announcement(text="Lecture on 18 December at 19:30", post_id=5, when=POSTED):
    return Post("examplevenue", post_id, when, text)


def test_a_post_answer_becomes_items_with_year_and_categories():
    answer = {"posts": [
        {"id": 0, "is_event": True, "title": " Ouija lecture ", "categories": ["talks", "bogus"], "price_gel": 15,
         "sessions": [{"day": 18, "month": 12, "hour": 19, "minute": 30}, {"day": 25, "month": 12, "hour": 20, "minute": 0}]},
        {"id": 1, "is_event": False, "title": "Photo recap", "categories": [], "price_gel": None, "sessions": []},
    ]}
    items = parse_post_events(answer, [announcement(), announcement(post_id=6)], "Example Hall", TODAY)
    assert [i.start for i in items] == [datetime(2026, 12, 18, 19, 30, tzinfo=TBILISI), datetime(2026, 12, 25, 20, 0, tzinfo=TBILISI)]
    assert items[0].title == "Ouija lecture" and items[0].venue == "Example Hall"
    assert items[0].categories == ["talks"] and items[0].price_gel == 15


def test_a_bad_post_answer_loses_events_but_never_makes_up_dates():
    answer = {"posts": [
        {"id": 0, "is_event": True, "title": "Past", "categories": [], "price_gel": -5,
         "sessions": [{"day": 1, "month": 12, "hour": 19, "minute": 0}]},  # before today
        {"id": 0, "is_event": True, "title": "Impossible", "categories": [], "price_gel": None,
         "sessions": [{"day": 31, "month": 2, "hour": 19, "minute": 0}, {"day": 12, "month": 12, "hour": 25, "minute": 0}, {"day": 12}]},
        {"id": 9, "is_event": True, "title": "No such post", "categories": [], "price_gel": None,
         "sessions": [{"day": 12, "month": 12, "hour": 19, "minute": 0}]},
        {"id": 0, "is_event": True, "title": "", "categories": [], "price_gel": None,
         "sessions": [{"day": 12, "month": 12, "hour": 19, "minute": 0}]},
    ]}
    assert parse_post_events(answer, [announcement()], "Hall", TODAY) == []


def test_post_extraction_failure_never_leaks_the_key():
    import pytest

    def boom(request):
        raise OSError("secret-key in headers")

    with pytest.raises(GeminiError) as err:
        gemini_post_events([announcement()], "Hall", "secret-key", fetch_json=boom)
    assert "secret-key" not in str(err.value)
    with pytest.raises(GeminiError):
        parse_post_events({"nope": 1}, [announcement()], "Hall", TODAY)


def test_only_recent_posts_with_text_are_sent():
    old = announcement(post_id=1, when=POSTED - timedelta(days=40))
    assert recent_posts([old, announcement(post_id=2), announcement(text="", post_id=3)], POSTED) == [announcement(post_id=2)]


def test_items_that_come_with_categories_keep_them_over_gemini_guesses():
    item = parse_post_events(
        {"posts": [{"id": 0, "is_event": True, "title": "Talk", "categories": ["talks"], "price_gel": None,
                    "sessions": [{"day": 18, "month": 12, "hour": 19, "minute": 30}]}]},
        [announcement()], "Hall", TODAY,
    )[0]
    assert event_draft(item, Guess(["music"], "Vera", "tbilisi", None))["categories"] == ["talks"]


# --- club listings by weekday (@tbiraving) -------------------------------------------------------

def _lineup_post(published="2026-12-10T12:00:00+04:00"):
    return Post("tbiraving", 3623, datetime.fromisoformat(published), "Thursday\n\n🤍 Birja² // apexwin / free")


def test_lineup_weekday_becomes_the_first_such_day_from_the_post_and_has_no_hour():
    from kartuli_ingest.telegram import parse_lineup_events

    answer = {"posts": [{"id": 0, "events": [
        {"venue": "Birja²", "title": "Birja² // apexwin", "lineup": "apexwin / free", "weekday": 3, "price_gel": 0},
        {"venue": "Mtkvarze", "title": "Mtkvarze // Dj", "weekday": 4, "hour": 23, "minute": 0},
        {"venue": "", "title": "no venue", "weekday": 4},
        {"venue": "Bassiani", "title": "no day"},
    ]}]}
    a, b = parse_lineup_events(answer, [_lineup_post()], today=date(2026, 12, 10))
    assert a.start.date() == date(2026, 12, 10) and a.all_day and a.categories == ["nightlife"] and a.description == "apexwin / free"
    assert b.start.date() == date(2026, 12, 11) and not b.all_day and b.start.hour == 23


def test_lineup_nights_already_past_are_dropped_and_a_confused_answer_raises():
    from kartuli_ingest.telegram import parse_lineup_events

    answer = {"posts": [{"id": 0, "events": [{"venue": "Birja²", "title": "x", "weekday": 3}]}]}
    assert parse_lineup_events(answer, [_lineup_post()], today=date(2026, 12, 11)) == []
    with pytest.raises(GeminiError):
        parse_lineup_events("nonsense", [_lineup_post()])


def test_an_all_day_draft_carries_the_flag_and_matches_a_crawled_event_of_the_same_day():
    from kartuli_ingest.telegram import parse_lineup_events

    answer = {"posts": [{"id": 0, "events": [{"venue": "Birja²", "title": "Birja² // apexwin", "weekday": 3}]}]}
    [item] = parse_lineup_events(answer, [_lineup_post()], today=date(2026, 12, 10))
    assert event_draft(item)["allDay"] is True
    late = datetime(2026, 12, 10, 23, 30, tzinfo=timezone(timedelta(hours=4)))
    assert is_crawled_duplicate(item, [(["Techno night"], ["Birja"], late)])
    assert not is_crawled_duplicate(item, [(["Techno night"], ["Birja"], late + timedelta(days=1))])


# --- listings channels ("afisha") ----------------------------------------------------------------


def _afisha_entry(title, city="tbilisi", venue="Example Hall"):
    return {"id": 0, "is_event": True, "title": title, "venue": venue, "city": city, "categories": ["music"],
            "price_gel": None, "sessions": [{"day": 18, "month": 12, "hour": 19, "minute": 0}]}


def test_a_listings_post_gives_each_event_its_venue_and_drops_other_cities():
    answer = {"posts": [_afisha_entry("Concert"), _afisha_entry("Hike", city="elsewhere"), _afisha_entry("Reading", venue=None)]}
    items = parse_post_events(answer, [announcement()], "", TODAY)
    assert [(i.title, i.venue) for i in items] == [("Concert", "Example Hall"), ("Reading", "")]


def test_the_same_announcement_in_two_channels_is_kept_once():
    from kartuli_ingest.telegram import drop_repeats

    items = parse_post_events(
        {"posts": [_afisha_entry("Winter Solstice Celebration"), _afisha_entry("YULE: Winter Solstice", venue="Hall"),
                   _afisha_entry("Winter Jazz")]},
        [announcement()], "", TODAY,
    )
    assert [i.title for i in drop_repeats(items)] == ["Winter Solstice Celebration", "Winter Jazz"]
