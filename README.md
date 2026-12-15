# kartuli-dzeba

An events listing for Tbilisi with a search bar that understands plain phrases such as "jazz tonight in Vera" or "free this weekend".

The site is one static Astro page. By default it runs on invented fixture events; built with `EVENTS_SOURCE=postgres` it lists the real events that the crawlers in `ingest/` (Python, Scrapy) have collected from Georgian ticketing sites into Postgres. The plan for connecting them is in [docs/system-design.md](docs/system-design.md).

## Features

- **Natural-language search.** Rule-based, with no AI service in the browser. It recognises dates ("tonight", "this weekend", "in January"), times of day and clock times ("after 9pm"), prices ("free", "under 30 lari"), districts and categories, and turns each into a removable chip. Leftover words are matched with typo tolerance, and across scripts: "hamleti" finds ჰამლეტი, and "балет" finds Ballet. Suggestions complete the phrase as you type.
- **Featured carousel** above the full list of events.
- **Add to calendar.** A Google Calendar link and a downloadable `.ics` file for every event.
- **Booking links.** Each card shows "Buy tickets", "Book a place" or "Register", or says that no booking is needed.
- **Georgian titles** next to English ones, in a font that covers the Georgian alphabet.
- Built mobile-first.

## Getting started

You need Node.js 22.18 or later. The tests run TypeScript directly through Node's built-in type stripping.

```sh
npm install
npm run dev
```

The dev server prints its URL, usually <http://localhost:4321>. It runs in the background; stop it with `npx astro dev stop`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run build` | Build the static site into `dist/` |
| `npm run preview` | Serve the built site |
| `npm test` | Run all tests (`src/**/*.test.ts`, `worker/**/*.test.ts`) with Node's test runner |
| `npm run check` | Type-check, including `.astro` files |
| `npm run images:placeholders` | Draw placeholder images for events whose image file is missing |
| `npm run db:up` | Start the local Postgres in Docker and wait until it is ready |
| `npm run db:psql` | Open a psql shell on it |
| `npm run db:down` | Stop it; the data stays in a Docker volume |
| `npm run worker:dev` | Run the Search Worker locally on port 8787, under Node |
| `npm run eval:gemini` | Check the real Gemini model against `worker/eval-cases.ts` (needs `GEMINI_API_KEY`) |

With fixtures, the app's clock is fixed at `MOCK_NOW` in `src/data/events.ts`, so "tonight" and "this weekend" always find fixture events, whatever today's date is.

### Real events instead of fixtures

```sh
npm run db:up                                        # local Postgres
(cd ingest && uv run scrapy crawl biletebi)          # fill it, see "Collecting real events"
EVENTS_SOURCE=postgres npm run build                 # or npm run dev (restart it to pick up new crawls)
```

`DATABASE_URL` picks another database (default: the local Docker one). Set these in the shell: a `.env` file is not read. The build reads the events once, with the real clock, and fails if the database is unreachable or holds no upcoming event that a crawl has seen in the last three days, so a broken or missed crawl can't empty the site. An event page with several showtimes becomes one card, showing its next date and "+N more dates"; a date search matches any of them. Sessions that a crawl hasn't seen for three days, cancelled ones and ended ones are left out. Events that the crawl couldn't place in a district never match a district search, and ones without a price never match "free" or "under 30". The soonest six events with a picture are featured. Pictures are loaded from the ticket seller's server, and each card links to the seller's page.

## Local database

The event store is Postgres. `docker-compose.yml` runs Postgres 17 for development on port 5433, so it doesn't clash with another Postgres on 5432 (set `POSTGRES_PORT` to change it):

```text
postgres://kartuli:kartuli@localhost:5433/kartuli_dzeba
```

`db/init/001_schema.sql` creates the `events` table the first time the container starts: one row per showtime, with a weighted full-text search column and trigram indexes for typo-tolerant title matching. After changing the schema, recreate the database with `docker compose down -v && npm run db:up`. The site doesn't read from the database yet.

## Project layout

```text
src/
  data/events.ts      fixture events, categories, districts and the mock clock
  lib/                search, suggestions, calendar export, formatting
  scripts/            client-side search UI
  components/, pages/ Astro components and the page; /calendar/<id>.ics files
  styles/global.css
worker/               Search Worker: Gemini turns a phrase into filters, rules are the fallback
ingest/               Python crawlers (Scrapy) that load real events into Postgres
db/init/              Postgres schema, applied when the local database is created
docs/system-design.md event sources, integrations, architecture and deployment
.github/workflows/     crawler tests, and the scheduled crawl
```

## Search Worker

`worker/` is a Cloudflare Worker, written as plain TypeScript that also runs under Node. `POST /api/search` with `{"q": "jazz tonight in Vera"}` (or `GET /api/search?q=...`) returns the matching event ids, the chips for the filters it found, and `source`: `gemini` or `rules`.

Gemini fills in a fixed JSON schema: a date phrase, time of day, price limit, districts, categories and free-text terms with synonyms in English, Georgian and Russian. The model never does date arithmetic; the Worker resolves "this weekend" or "Friday" against Tbilisi time and drops any district or category outside our lists. If Gemini has no key, is slower than `GEMINI_TIMEOUT_MS` (2500 ms by default), or answers with something unusable, the rule-based parser in `src/lib/search.ts` answers instead. Repeated phrases are cached in memory for an hour, so a popular search calls Gemini once per isolate.

```sh
GEMINI_API_KEY=... npm run worker:dev   # or put the key in .env
curl 'localhost:8787/api/search?q=jazz+tonight'
GEMINI_API_KEY=... npm run eval:gemini  # runs the phrases in worker/eval-cases.ts against the real model
```

Settings: `GEMINI_API_KEY`, `GEMINI_MODEL` (default `gemini-3.5-flash-lite`; `gemini-flash-latest` has no free-tier quota), `GEMINI_TIMEOUT_MS`, `ALLOWED_ORIGIN` (the site's origin, for CORS). The search phrase is sent to Google, so the privacy notice has to say so. Nothing is deployed: the root `wrangler.jsonc` is one Worker, `kartulidzeba`, serving `dist/` and running `worker/` for `/api/*` only (same origin, so `ALLOWED_ORIGIN` is only for local development). It bundles with `wrangler deploy --dry-run` but has not been deployed. Build the site with `PUBLIC_SEARCH_API=/api/search PUBLIC_SUBMIT_API=/api/submit`; `SANITY_WRITE_TOKEN` is a Worker secret. For now the Worker searches the fixtures against the mock clock, and the site's search box asks it only when `PUBLIC_SEARCH_API` is set (for example `http://localhost:8787/api/search` in `.env`, with `npm run worker:dev` running): on Enter, Gemini's reading becomes the chips, × drops one without asking again, and typing goes back to the rule-based parser. The results are always computed in the browser from the page's own events.

## Collecting real events

The crawlers live in `ingest/`, a separate Python 3.13 project managed with [uv](https://docs.astral.sh/uv/). There is one Scrapy spider per site. Each spider turns pages into one record per showtime, with times in Tbilisi time. A pipeline then merges each session's Georgian and English pages, drops sessions that have already started and upserts the rest into Postgres.

| Source | Spider | How it reads the site |
| --- | --- | --- |
| [biletebi.ge](https://biletebi.ge) | `biletebi` | Plain HTTP. Category sitemaps list the event pages, and each page embeds its data in its Next.js payload. |
| [tkt.ge](https://tkt.ge) | `tkt` | Show pages are filled in by JavaScript, so they are rendered in headless Chromium (Playwright). The spider reads the page's public schema.org data and never calls tkt.ge's private API. |

```sh
npm run db:up                         # local Postgres on port 5433
cd ingest
uv sync
uv run playwright install chromium    # once, for tkt.ge
uv run scrapy crawl biletebi          # writes to the local database
uv run scrapy crawl tkt -a categories=opera -s CLOSESPIDER_PAGECOUNT=10 -s DRY_RUN=1   # a trial run that writes nothing
uv run pytest                         # add DATABASE_URL=... to include the database tests
```

Before writing, the pipeline leaves out sessions that have already started and events in other Georgian cities (the ticket sites list the whole country): coordinates decide first, then the street address, then other city names in the venue or title. biletebi.ge gives coordinates in the venue's Google Maps link. Events with no location clue are kept. A price of 0 from biletebi.ge counts as unknown when the event is sold out or sales haven't opened, since the site reports 0 for both.

A crawl that goes wrong exits with status 1, so GitHub Actions reports it: it found no events, over half the event pages gave none, over 30% of requests were refused, a parser raised, or the database write failed. The connection is retried a few times first. Trial runs with `CLOSESPIDER_PAGECOUNT` are judged only on parser and database errors. Source categories that `store.py` doesn't know are logged at the end of the crawl.

`DATABASE_URL` picks another database; without it the spiders write to the local one. The crawlers make one request at a time, about a second apart, and obey robots.txt. A failed page is logged and skipped.

On GitHub, `.github/workflows/crawl.yml` runs both spiders once a day, and you can also start it from the Actions tab. It writes to the database in the `DATABASE_URL` repository secret and does nothing until that secret is set. Before turning it on, check the open questions in the design doc. The most important is whether the sites' terms allow automated collection or whether a partner feed is needed.

## Status

- The site uses invented events only. Venues are real Tbilisi places, but the events, lineups and prices are made up.
- The language menu (EN / KA / RU) and the "Tip me" links are placeholders.
- Planned: the site on Cloudflare Workers, built from the events in a cloud Postgres; a small TypeScript Worker that uses Gemini to turn unusual search phrases into filters; Sanity for curated events. Today's rule-based search stays as the fallback. See [docs/system-design.md](docs/system-design.md).

## License

[MIT](LICENSE)
