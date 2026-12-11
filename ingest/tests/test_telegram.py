"""Roundup parsing and draft creation, on invented posts (no network)."""

from datetime import date, datetime, timedelta, timezone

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
