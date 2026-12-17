"""The Instagram reader, on invented rows and answers (no network)."""

import json
from datetime import date

from kartuli_ingest import instagram
from kartuli_ingest.instagram import fetch_image, fetch_rows, gemini_events, parse_posts, request_parts
from kartuli_ingest.telegram import doc_id, event_draft

ROW = {
    "shortCode": "ABC123",
    "ownerUsername": "examplebar",
    "timestamp": "2026-12-10T12:00:00.000Z",
    "caption": "Jazz night on Saturday",
    "displayUrl": "https://x.cdninstagram.com/a.jpg",
    "images": ["https://x.cdninstagram.com/a.jpg", "https://x.cdninstagram.com/b.jpg"],
}


def answer(**event):
    entry = {
        "id": 0, "is_event": True, "title": "Jazz night", "venue": None, "city": "unknown",
        "sessions": [{"day": 12, "month": 12, "hour": 20, "minute": 0}], "categories": ["music"], "price_gel": 20,
        **event,
    }
    return lambda request: {"candidates": [{"content": {"parts": [{"text": json.dumps({"posts": [entry]})}]}}]}


def read(monkeypatch, **event):
    monkeypatch.setattr(instagram, "ACCOUNTS", {"examplebar": "Example Bar"})
    return gemini_events(parse_posts([ROW]), "key", send=answer(**event), image=lambda url: None, today=date(2026, 12, 11))


def test_error_and_incomplete_rows_are_left_out():
    [post] = parse_posts([ROW, {"error": "not_found"}, {"shortCode": "x"}, "junk"])
    assert post.url == "https://www.instagram.com/p/ABC123/"
    assert post.images == ["https://x.cdninstagram.com/a.jpg", "https://x.cdninstagram.com/b.jpg"]


def test_a_post_without_a_venue_takes_its_accounts_and_makes_an_instagram_draft(monkeypatch):
    [item] = read(monkeypatch)
    doc = event_draft(item)
    assert doc["_id"].startswith("drafts.ig-")
    assert (doc["venue"], doc["newsSource"]) == ("Example Bar", "instagram.com/examplebar")
    assert doc["newsUrl"] == "https://www.instagram.com/p/ABC123/"
    assert "description" not in doc


def test_a_reworded_title_keeps_the_draft_id(monkeypatch):
    [first], [second] = read(monkeypatch), read(monkeypatch, title="An evening of jazz", venue="Elsewhere Hall")
    assert second.venue == "Elsewhere Hall"
    assert doc_id(first) == doc_id(second)


def test_events_outside_tbilisi_are_dropped(monkeypatch):
    assert read(monkeypatch, city="elsewhere") == []


def test_images_follow_their_post():
    parts = request_parts(parse_posts([ROW]), image=lambda url: ("image/jpeg", b"x"))
    assert [list(p)[0] for p in parts] == ["text", "inlineData", "inlineData"]


def test_only_instagram_image_hosts_are_fetched():
    assert fetch_image("https://example.com/a.jpg") is None
    assert fetch_image("file:///etc/hosts") is None


def test_the_run_is_capped_and_the_token_is_in_a_header():
    seen = []
    fetch_rows(["a", "b"], "secret", 14, 10, send=lambda request: seen.append(request) or [])
    [request] = seen
    assert "maxItems=20" in request.full_url and "secret" not in request.full_url
    assert json.loads(request.data)["onlyPostsNewerThan"] == "14 days"


def test_csv_rows_that_are_places_give_a_default_venue(tmp_path):
    path = tmp_path / "a.csv"
    path.write_text("\ufeffhandle,name,organizer_type\nexamplebar,Example Bar,venue\nquiz,Quiz Co,organizer\n", encoding="utf-8")
    assert instagram.read_csv(path) == {"examplebar": "Example Bar", "quiz": ""}


def test_images_over_the_request_budget_are_left_out(monkeypatch):
    monkeypatch.setattr(instagram, "MAX_REQUEST_IMAGE_BYTES", 3)
    parts = request_parts(parse_posts([ROW]), image=lambda url: ("image/jpeg", b"xx"))
    assert [list(p)[0] for p in parts] == ["text", "inlineData"]


def test_a_midnight_start_is_taken_as_no_start_time(monkeypatch):
    assert read(monkeypatch, sessions=[{"day": 12, "month": 12, "hour": 0, "minute": 0}]) == []
