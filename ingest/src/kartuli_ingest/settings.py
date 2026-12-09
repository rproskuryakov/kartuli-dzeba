"""Scrapy settings for the event crawlers. Run a spider with `uv run scrapy crawl biletebi`."""

BOT_NAME = "kartuli_ingest"
SPIDER_MODULES = ["kartuli_ingest.spiders"]
NEWSPIDER_MODULE = "kartuli_ingest.spiders"

USER_AGENT = "kartuli-dzeba-crawler/0.1"

# Be gentle: one request at a time per site, about a second apart, slower if the site slows down.
ROBOTSTXT_OBEY = True
CONCURRENT_REQUESTS_PER_DOMAIN = 1
DOWNLOAD_DELAY = 1.0
AUTOTHROTTLE_ENABLED = True
AUTOTHROTTLE_START_DELAY = 1.0
AUTOTHROTTLE_TARGET_CONCURRENCY = 1.0
RETRY_TIMES = 2

ITEM_PIPELINES = {"kartuli_ingest.pipelines.PostgresPipeline": 300}
# Loaded after Scrapy's own stats extension, so it can mark a crawl that found nothing as failed.
EXTENSIONS = {"kartuli_ingest.health.HealthCheck": 900}

# tkt.ge pages are rendered in headless Chromium; requests without `playwright` in their meta
# (sitemaps, biletebi.ge pages) still use Scrapy's own downloader.
DOWNLOAD_HANDLERS = {
    "http": "scrapy_playwright.handler.ScrapyPlaywrightDownloadHandler",
    "https": "scrapy_playwright.handler.ScrapyPlaywrightDownloadHandler",
}
PLAYWRIGHT_BROWSER_TYPE = "chromium"
PLAYWRIGHT_LAUNCH_OPTIONS = {"headless": True}
PLAYWRIGHT_DEFAULT_NAVIGATION_TIMEOUT = 45_000
# The JSON-LD needs scripts and API calls, not pictures, styles or fonts.
PLAYWRIGHT_ABORT_REQUEST = "kartuli_ingest.settings.skip_heavy_resources"


def skip_heavy_resources(request) -> bool:  # noqa: ANN001 - a playwright Request
    return request.resource_type in ("image", "stylesheet", "font", "media")


FEED_EXPORT_ENCODING = "utf-8"
LOG_LEVEL = "INFO"
