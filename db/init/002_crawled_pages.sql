-- Which event pages the crawlers have fetched and when, so a crawl can skip pages it read recently
-- (incremental crawling). Also created on demand by ingest/src/kartuli_ingest/incremental.py, so
-- existing databases need no manual step.
CREATE TABLE IF NOT EXISTS crawled_pages (
  source      text NOT NULL,
  url         text NOT NULL,
  fetched_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source, url)
);
