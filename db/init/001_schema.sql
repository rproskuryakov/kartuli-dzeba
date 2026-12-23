-- Event store schema. Runs once, when the database volume is first created.
--
-- One row per session (showtime), matching SourceEvent in src/ingest/types.ts. Rows are keyed
-- by (source, source_id), so a crawl can upsert what it saw.
--
-- Search: Postgres has no Georgian text search configuration, so Georgian text uses `simple`
-- (lowercasing, no stemming). English and Russian titles get their own stemming configs.
-- pg_trgm adds typo- and transliteration-tolerant matching on titles.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE events (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source          text NOT NULL,                 -- 'biletebi.ge', 'tkt.ge', 'sanity', …
  source_id       text NOT NULL,                 -- stable per session within the source
  url             text NOT NULL,
  first_url       text,                          -- url when first stored; the site's address is made from it

  title_en        text,
  title_ka        text,
  title_ru        text,
  CHECK (coalesce(title_en, title_ka, title_ru) IS NOT NULL),

  source_category text,                          -- the source's own slug, such as 'concerts'
  categories      text[] NOT NULL DEFAULT '{}',  -- ours, from CATEGORIES in src/data/events.ts; first is primary
  starts_at       timestamptz NOT NULL,
  ends_at         timestamptz,
  all_day         boolean NOT NULL DEFAULT false,  -- dates only: starts_at is 05:00 of the first day, ends_at 23:59 of the last

  venue_en        text,
  venue_ka        text,
  venue_ru        text,
  venue_address   text,
  lat             double precision,
  lng             double precision,
  district        text,                          -- ours, from DISTRICTS; set by venue matching

  price_min_gel   numeric(10, 2),
  price_max_gel   numeric(10, 2),
  sold_out        boolean NOT NULL DEFAULT false,
  status          text NOT NULL DEFAULT 'scheduled'
                  CHECK (status IN ('scheduled', 'cancelled', 'postponed', 'rescheduled')),
  image_url       text,
  organizer       text,                          -- as the source shows it (biletebi.ge only)
  description_en  text,                          -- plain text from the source's page, per language
  description_ka  text,
  description_ru  text,

  first_seen_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at    timestamptz NOT NULL DEFAULT now(),

  -- Weighted full-text document: titles (A) outrank venue names (B). Categories are filters, not
  -- search text: array_to_string() is not immutable, so a generated column can't use it.
  search tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('english'::regconfig, coalesce(title_en, '')), 'A') ||
    setweight(to_tsvector('simple'::regconfig,  coalesce(title_ka, '')), 'A') ||
    setweight(to_tsvector('russian'::regconfig, coalesce(title_ru, '')), 'A') ||
    setweight(to_tsvector('simple'::regconfig,
      coalesce(venue_en, '') || ' ' || coalesce(venue_ka, '') || ' ' || coalesce(venue_ru, '')), 'B')
  ) STORED,

  UNIQUE (source, source_id)
);

CREATE INDEX events_search_idx ON events USING gin (search);

-- Fuzzy title matching: similarity() and the % operator.
CREATE INDEX events_title_trgm_idx ON events USING gin (
  (coalesce(title_en, '') || ' ' || coalesce(title_ka, '') || ' ' || coalesce(title_ru, '')) gin_trgm_ops
);

CREATE INDEX events_starts_at_idx ON events (starts_at);
CREATE INDEX events_categories_idx ON events USING gin (categories);
CREATE INDEX events_district_starts_at_idx ON events (district, starts_at);
