-- Articles that mention city events (tree lighting, Tbilisoba), for a person to turn into events.
-- Also created on demand by ingest/src/kartuli_ingest/news.py, so existing databases need no step.
CREATE TABLE IF NOT EXISTS news_candidates (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source text NOT NULL,
  url text NOT NULL,
  title text NOT NULL,
  summary text,
  published_at timestamptz,
  matched text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'accepted', 'rejected')),
  duplicate_of bigint REFERENCES news_candidates (id), -- the earlier candidate about the same story
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source, url)
);
ALTER TABLE news_candidates ADD COLUMN IF NOT EXISTS duplicate_of bigint REFERENCES news_candidates (id);
