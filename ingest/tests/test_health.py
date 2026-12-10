import psycopg
import pytest

from kartuli_ingest.health import crawl_problems
from kartuli_ingest.store import connect_with_retry

HEALTHY = {"kartuli/records": 120, "kartuli/pages_ok": 80, "kartuli/pages_empty": 3, "response_received_count": 90}


def test_a_healthy_crawl_has_no_problems():
    assert crawl_problems(HEALTHY, "finished") == []


def test_finding_nothing_is_a_failure():
    (problem,) = crawl_problems({"response_received_count": 40}, "finished")
    assert "no events were found" in problem


def test_trial_runs_are_not_judged_on_volume():
    assert crawl_problems({}, "closespider_pagecount") == []


def test_a_parser_that_no_longer_fits_the_site_is_a_failure():
    stats = {**HEALTHY, "kartuli/pages_ok": 10, "kartuli/pages_empty": 40}
    (problem,) = crawl_problems(stats, "finished")
    assert "40 of 50 event pages" in problem
    # Too few pages to say.
    assert crawl_problems({**HEALTHY, "kartuli/pages_ok": 1, "kartuli/pages_empty": 5}, "finished") == []


def test_being_blocked_is_a_failure():
    stats = {**HEALTHY, "downloader/response_status_count/403": 60, "downloader/response_status_count/200": 90}
    (problem,) = crawl_problems(stats, "finished")
    assert "60 requests" in problem
    # A few missing pages are normal.
    assert crawl_problems({**HEALTHY, "downloader/response_status_count/404": 3}, "finished") == []


def test_store_and_parser_errors_count_even_on_a_trial_run():
    assert crawl_problems({"kartuli/store_failed": True}, "closespider_pagecount") == ["writing to the database failed"]
    assert len(crawl_problems({"spider_exceptions/KeyError": 2}, "closespider_pagecount")) == 1


def test_connect_retries_then_gives_up(monkeypatch):
    tries, naps = [], []

    def flaky(url):
        tries.append(url)
        if len(tries) < 3:
            raise psycopg.OperationalError("connection refused\nmore detail")
        return "connection"

    assert connect_with_retry("db://x", connect=flaky, sleep=naps.append) == "connection"
    assert naps == [3.0, 6.0]

    tries.clear()

    def down(url):
        tries.append(url)
        raise psycopg.OperationalError("down")

    with pytest.raises(psycopg.OperationalError):
        connect_with_retry("db://x", attempts=3, connect=down, sleep=lambda s: None)
    assert len(tries) == 3


def test_other_errors_are_not_retried():
    def bad(url):
        raise psycopg.ProgrammingError("invalid dsn")

    with pytest.raises(psycopg.ProgrammingError):
        connect_with_retry("x", connect=bad, sleep=lambda s: pytest.fail("slept"))


def test_an_incremental_run_with_everything_fresh_is_healthy():
    assert crawl_problems({"kartuli/pages_skipped": 400}, "finished") == []
    # But skipping some pages doesn't excuse fetching others and finding nothing.
    assert crawl_problems({"kartuli/pages_skipped": 400, "kartuli/pages_empty": 3}, "finished")
