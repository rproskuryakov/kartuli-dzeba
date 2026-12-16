"""Reads the recent Instagram posts of chosen accounts, through Apify, into Sanity drafts.

    uv run python -m kartuli_ingest.instagram [--dry-run] [--account NAME ...] [--days N]
                                              [--limit N] [--posts-file FILE]

Apify's `apify/instagram-scraper` returns each account's posts (caption, date, image links) without an
Instagram login; it needs `APIFY_TOKEN` and bills per post returned, so a run is capped at `--limit`
posts per account and `MAX_CHARGE_USD` in all. Gemini (`GEMINI_API_KEY`) reads each post's caption
and first images, because venues often put the date only on the poster. Like the Telegram reader, it
makes unpublished `event` drafts (ids `ig-…`, needs `SANITY_WRITE_TOKEN`) for a person or
`autopublish` to check. Only the facts go into a draft: no caption text and no pictures are copied.

`--posts-file` keeps Apify's answer: if FILE exists it is read instead of calling Apify, otherwise it
is written there, so a run can be repeated without paying twice (image links expire after a few days).
Instagram's terms forbid automated collection without permission.
"""

from __future__ import annotations

import argparse
import base64
import json
import logging
import os
import sys
import urllib.error
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from datetime import date, datetime, timedelta
from pathlib import Path
from urllib.parse import urlsplit

from .news import GEMINI_MODEL, GEMINI_TIMEOUT_SECONDS, GeminiError, Sanity, SanityError
from .telegram import (
    AFISHA_PROMPT,
    AFISHA_SCHEMA,
    AFISHA_TEXT_LIMIT,
    TBILISI,
    Item,
    Post,
    doc_id,
    drop_repeats,
    in_tbilisi_item,
    is_crawled_duplicate,
    load_crawled,
    parse_post_events,
    save_items,
)

logger = logging.getLogger("kartuli_ingest.instagram")

#: Account name -> the venue its events are at when a post names none ("" for a listings account).
ACCOUNTS: dict[str, str] = {}

ACTOR_URL = "https://api.apify.com/v2/acts/apify~instagram-scraper/run-sync-get-dataset-items"
APIFY_TIMEOUT_SECONDS = 320  # the synchronous endpoint itself gives up after 300
MAX_CHARGE_USD = 1.0
DEFAULT_DAYS = 14
DEFAULT_LIMIT = 10
#: Images of one post sent to Gemini (a carousel's programme is usually on the first slides).
MAX_IMAGES = 3
MAX_IMAGE_BYTES = 4_000_000
IMAGE_HOSTS = (".cdninstagram.com", ".fbcdn.net")
POSTS_PER_REQUEST = 5  # images make a request large

PROMPT = (
    AFISHA_PROMPT.replace("a Telegram channel that lists things to do in", "the Instagram accounts of places in")
    + " Each post is given as its JSON (id, date, account, caption) followed by its images. Read the "
    "images too: posters often carry the date, time and price that the caption leaves out."
)


class ApifyError(Exception):
    pass


@dataclass
class InstagramPost(Post):
    code: str = ""
    images: list[str] = field(default_factory=list)
    prefix = "ig"

    @property
    def url(self) -> str:
        return f"https://www.instagram.com/p/{self.code}/"

    @property
    def source(self) -> str:
        return f"instagram.com/{self.channel}"

    def id_key(self, start: datetime, title: str, venue: str) -> str:
        """The post and the hour: Gemini may word a title differently on the next run."""
        return f"{self.code}\n{start.isoformat()}"


def parse_posts(rows: list) -> list[InstagramPost]:
    """Apify's rows as posts. A row for an account that couldn't be read carries `error`; it and any
    row without a code or date are left out."""
    posts = []
    for row in rows:
        if not isinstance(row, dict) or row.get("error"):
            continue
        code, owner, stamp = row.get("shortCode"), row.get("ownerUsername"), row.get("timestamp")
        if not (isinstance(code, str) and isinstance(owner, str) and isinstance(stamp, str)):
            continue
        try:
            published = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
        except ValueError:
            continue
        images = [u for u in [row.get("displayUrl"), *(row.get("images") or [])] if isinstance(u, str)]
        caption = row.get("caption")
        posts.append(
            InstagramPost(
                owner, 0, published, caption if isinstance(caption, str) else "",
                code=code, images=list(dict.fromkeys(images))[:MAX_IMAGES],
            )
        )
    return posts


def fetch_rows(accounts: list[str], token: str, days: int, limit: int, send: Callable | None = None) -> list:
    """One run of the actor over all the accounts. Raises ApifyError."""
    body = {
        "directUrls": [f"https://www.instagram.com/{a}/" for a in accounts],
        "resultsType": "posts",
        "resultsLimit": limit,
        "onlyPostsNewerThan": f"{days} days",
    }
    request = urllib.request.Request(
        f"{ACTOR_URL}?maxItems={limit * len(accounts)}&maxTotalChargeUsd={MAX_CHARGE_USD}",
        data=json.dumps(body).encode(),
        headers={"content-type": "application/json", "authorization": f"Bearer {token}"},
    )

    def http(req: urllib.request.Request) -> object:
        with urllib.request.urlopen(req, timeout=APIFY_TIMEOUT_SECONDS) as response:
            return json.load(response)

    try:
        rows = (send or http)(request)
    except urllib.error.HTTPError as err:  # Apify's message, never the request: it holds the token
        raise ApifyError(f"HTTP {err.code}: {err.read(300).decode('utf-8', 'replace')}") from None
    except Exception as err:
        raise ApifyError(type(err).__name__) from None
    if not isinstance(rows, list):
        raise ApifyError("unexpected answer")
    return rows


def fetch_image(url: str) -> tuple[str, bytes] | None:
    """(mime type, bytes) of a post image, or None. Only Instagram's own image hosts are asked."""
    parts = urlsplit(url)
    if parts.scheme != "https" or not (parts.hostname or "").endswith(IMAGE_HOSTS):
        return None
    try:
        with urllib.request.urlopen(url, timeout=30) as response:
            mime = response.headers.get_content_type()
            data = response.read(MAX_IMAGE_BYTES + 1)
    except Exception:
        return None
    if mime not in ("image/jpeg", "image/png", "image/webp") or len(data) > MAX_IMAGE_BYTES:
        return None
    return mime, data


def request_parts(posts: list[InstagramPost], image=fetch_image) -> list[dict]:
    parts: list[dict] = []
    for n, post in enumerate(posts):
        head = {
            "id": n,
            "posted": post.published.astimezone(TBILISI).date().isoformat(),
            "account": post.channel,
            "text": post.text[:AFISHA_TEXT_LIMIT],
        }
        parts.append({"text": json.dumps(head, ensure_ascii=False)})
        for url in post.images:
            if got := image(url):
                parts.append({"inlineData": {"mimeType": got[0], "data": base64.b64encode(got[1]).decode()}})
    return parts


def gemini_events(
    posts: list[InstagramPost],
    api_key: str,
    send: Callable | None = None,
    image=fetch_image,
    today: date | None = None,
) -> list[Item]:
    """The events in one batch of posts. A post that names no venue takes its account's. Only public
    post text and images are sent. Raises GeminiError."""
    if not posts:
        return []
    body = {
        "systemInstruction": {"parts": [{"text": PROMPT}]},
        "contents": [{"role": "user", "parts": request_parts(posts, image)}],
        "generationConfig": {"responseMimeType": "application/json", "responseSchema": AFISHA_SCHEMA, "temperature": 0},
    }
    url = (
        "https://generativelanguage.googleapis.com/v1beta/models/"
        f"{os.environ.get('GEMINI_MODEL') or GEMINI_MODEL}:generateContent"
    )
    request = urllib.request.Request(
        url, data=json.dumps(body).encode(), headers={"content-type": "application/json", "x-goog-api-key": api_key}
    )

    def http(req: urllib.request.Request) -> object:
        with urllib.request.urlopen(req, timeout=GEMINI_TIMEOUT_SECONDS * 2) as response:
            return json.load(response)

    try:
        reply = (send or http)(request)
        answer = json.loads(reply["candidates"][0]["content"]["parts"][0]["text"])  # type: ignore[index]
    except Exception as err:  # never the request: the key is in its headers
        raise GeminiError(type(err).__name__) from None
    items = parse_post_events(answer, posts, "", today)
    return [i if i.venue else replace(i, venue=ACCOUNTS.get(i.post.channel, "")) for i in items]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--dry-run", action="store_true", help="print the items, write nothing to Sanity")
    parser.add_argument("--account", action="append", help="read this account instead of ACCOUNTS (repeatable)")
    parser.add_argument("--days", type=int, default=DEFAULT_DAYS, help="how far back to read")
    parser.add_argument("--limit", type=int, default=DEFAULT_LIMIT, help="most posts per account (billed)")
    parser.add_argument("--posts-file", type=Path, help="reuse or save Apify's answer")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(message)s")

    accounts = args.account or list(ACCOUNTS)
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        logger.error("GEMINI_API_KEY is not set")
        return 1
    if args.posts_file and args.posts_file.exists():
        rows = json.loads(args.posts_file.read_text())
    else:
        if not accounts:
            logger.error("no accounts: fill in ACCOUNTS or pass --account")
            return 1
        token = os.environ.get("APIFY_TOKEN")
        if not token:
            logger.error("APIFY_TOKEN is not set")
            return 1
        try:
            rows = fetch_rows(accounts, token, args.days, args.limit)
        except ApifyError as err:
            logger.error("Apify: %s", err)
            return 1
        if args.posts_file:
            args.posts_file.write_text(json.dumps(rows, ensure_ascii=False))

    # Pinned posts come back however old they are.
    posts = parse_posts(rows)
    now = datetime.now(TBILISI)
    recent = [p for p in posts if now - p.published <= timedelta(days=args.days)]
    for row in rows:
        if isinstance(row, dict) and row.get("error"):
            logger.warning("%s: %s", row.get("inputUrl") or row.get("username"), row.get("errorDescription") or row["error"])
    logger.info("%d rows from Apify, %d posts from the last %d days", len(rows), len(recent), args.days)

    items: list[Item] = []
    failed = 0
    batches = [recent[at : at + POSTS_PER_REQUEST] for at in range(0, len(recent), POSTS_PER_REQUEST)]
    for batch in batches:
        try:
            items.extend(gemini_events(batch, api_key))
        except GeminiError as err:
            logger.error("Gemini failed (%s) on posts of %s", err, ", ".join(sorted({p.channel for p in batch})))
            failed += 1
    items = [i for i in items if in_tbilisi_item(i)]
    items = drop_repeats(list({doc_id(i): i for i in items}.values()))
    logger.info("%d upcoming sessions", len(items))
    if os.environ.get("DATABASE_URL") and items:
        try:
            crawled = load_crawled(os.environ["DATABASE_URL"], items)
            kept = [i for i in items if not is_crawled_duplicate(i, crawled)]
            logger.info("%d left out: a crawled event has the same start and venue or title", len(items) - len(kept))
            items = kept
        except Exception as err:
            logger.warning("could not compare with crawled events (%s)", type(err).__name__)

    if args.dry_run:
        for item in sorted(items, key=lambda i: i.start):
            price = "" if item.price_gel is None else f" · {item.price_gel:g} GEL"
            print(f"{item.start:%a %d.%m %H:%M}  {item.title}  @ {item.venue or '?'}{price}  {item.post.url}")
    elif items:
        try:
            logger.info("%d new drafts in Sanity", save_items(Sanity.from_env(), items, api_key))
        except SanityError as err:
            logger.error("Sanity: %s", err)
            return 1
    return 1 if batches and failed == len(batches) else 0


if __name__ == "__main__":
    sys.exit(main())
