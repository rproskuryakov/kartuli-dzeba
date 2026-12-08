# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

A mockup of an events listing for Tbilisi with a natural-language search bar. Astro 7 + TypeScript (strict), one static page. The site has no backend yet: all its data comes from fixtures. `ingest/` is a separate Python project (Scrapy, uv) that crawls real events into Postgres; the site doesn't use them yet. For the MVP there are no accounts, saved events, reminders or emails. Backend code, when needed (the Gemini search function first), is TypeScript on Cloudflare Workers; only ingest is Python, run by GitHub Actions.

## Commands

- `npm run dev`: dev server. Astro 7 runs it as a background daemon and prints the URL; it moves to the next free port if 4321 is taken. Stop it with `npx astro dev stop`.
- `npm run build` / `npm run preview`: static build to `dist/`.
- `npm run check`: type-check (`astro check`), including `.astro` files.
- `npm run images:placeholders`: draws placeholder art for events that name an image file that doesn't exist yet, into `src/assets/events/`. It never overwrites existing files unless you pass `-- --force`, so real photos are safe.
- `npm run db:up` / `db:down` / `db:psql`: local Postgres 17 in Docker (`docker-compose.yml`), on host port 5433 because 5432 may belong to another project. `db/init/*.sql` runs only when the volume is first created; after changing it, run `docker compose down -v && npm run db:up`.
- Crawlers, from `ingest/`: `uv sync`, `uv run playwright install chromium` (once), `uv run scrapy crawl biletebi` or `tkt` (writes to `DATABASE_URL`, default the local Docker database; add `-s DRY_RUN=1` to write nothing and `-s CLOSESPIDER_PAGECOUNT=N` for a short trial), `uv run pytest`.
- `npm test`: runs `src/**/*.test.ts` with Node's built-in test runner and native TypeScript type stripping, with no bundler or test framework. Run one test with `node --test --test-name-pattern="weekend" src/lib/search.test.ts`.

Because the tests run under Node's type stripping, code under `src/lib` and `src/data` must use only erasable TypeScript (no enums, namespaces or constructor parameter properties) and import with explicit `.ts` extensions.

## Architecture

- `src/data/events.ts`: fixture events, the category and district vocabularies, and `MOCK_NOW`. The app's clock is fixed at `MOCK_NOW`, not the real time, so relative queries ("tonight", "this weekend") always resolve against the fixtures. When you add fixtures, keep their dates around that moment.
- `src/lib/search.ts`: the "intelligent" search, all rule-based. `parseQuery` runs ordered regex rules over the query (when → time of day → price → district → category → multi-word synonyms), blanking each match out so later rules skip it; any words left over become free-text terms. Each recognised piece becomes a `Chip` that records its character spans in the raw query, which is how `removeChip` edits the input text. `searchEvents` applies the structured filters strictly, then scores the terms against weighted fields (exact > prefix > Levenshtein). If no event matches every term, it falls back to events matching any term and sets `relaxed`.
- All times are Tbilisi time (UTC+4, no DST), computed with a fixed offset in `search.ts` and with `timeZone: 'Asia/Tbilisi'` in `format.ts`. A "day" in a date filter runs until 05:00 the next morning, so late-night events count for the evening they start.
- `src/pages/index.astro` renders every card at build time. The client script, `src/scripts/search-ui.ts`, imports the same `search.ts` and `EVENTS` and only shows, hides and reorders the existing card elements. It does not render cards itself. The query is kept in `?q=`. Page order: search, then the Featured carousel (events with `featured: true`; always visible, and a slide whose event the current search filters out clears the search before jumping to its card), then the list of all events.
- `src/lib/suggest.ts` powers the search box's suggestion list, an ARIA combobox wired up in `search-ui.ts`. It completes the phrase at the caret from `SUGGESTED_PHRASES`, and a test checks that every phrase there parses to exactly one chip. When you add a phrase, make sure the parser understands it.
- `src/lib/calendar.ts` builds the "add to calendar" outputs: a Google Calendar link, and `.ics` files served at `/calendar/<id>.ics` by `src/pages/calendar/[id].ics.ts`. ICS lines are folded at 75 UTF-8 bytes, which matters for Georgian titles.
- Event images: `image.file` in the fixtures names a file in `src/assets/events/`. `src/lib/images.ts` resolves it with `import.meta.glob`, because the data module has to stay importable by Node, so it can't import images. The build fails if a named file is missing. Current images are generated placeholders, and their `alt` is empty because they're decorative. A real photo needs a real `alt`.
- Booking: `booking` on an event (`tickets`, `booking` or `registration`, plus a URL) becomes the main button on its card, and the link also goes into the calendar exports. Events without it show "No booking needed" (free) or "Pay at the door" (paid). Fixture links use example.com because the events are invented. Don't put made-up paths on real ticket sites.
- `src/config.ts` holds site settings. `SUPPORT_LINKS` feeds the "Tip me" menu in the header (`TipMenu.astro`, a native `<details>`); it points at the platforms' home pages until real Boosty and Patreon page addresses are set. `LangMenu.astro` beside it is a mockup: it remembers EN / KA / RU in localStorage but doesn't translate anything, so the document stays `lang="en"`. Both header menus share the `.hdr-menu` styles.
- `ingest/` (Python 3.13, uv, Scrapy): parsing lives in plain modules (`biletebi.py`, `tkt.py`, `common.py`) that turn a page into `SourceEvent` records (`models.py`): one per session, times as aware datetimes in Tbilisi time. Spiders in `spiders/` only fetch: biletebi.ge over plain HTTP, tkt.ge rendered in Chromium through scrapy-playwright, waiting for the event JSON-LD (the page never goes network-idle). `pipelines.py` keeps every record until the spider closes, then merges languages by `(source, source_id)`, drops past sessions and upserts through `store.py`, which maps source categories to ours and never blanks a stored title or venue. tkt.ge must be read only from the rendered page's public JSON-LD, never its private `gateway.tkt.ge` API. Tests (`uv run pytest` in `ingest/`) use synthetic pages, not copies of the real sites; the database test runs only when `DATABASE_URL` is set. `.github/workflows/crawl.yml` runs the spiders every six hours against the `DATABASE_URL` secret.
- Design mobile-first: phones matter more than desktop. Keep tap targets at least 40–44px, keep the search input at 16px or more (iOS zooms into smaller inputs), and check at 390px wide with touch emulation, not only with a narrow desktop window (headless Chrome won't go below about 500px).
- Styles are in `src/styles/global.css` (global, not scoped, because the script creates the chip elements). The look follows AstroPaper's light theme (one accent colour, Google Sans Code, dashed links); keep it light-only. Fonts load through Astro's Fonts API (`astro.config.mjs`): Noto Sans Georgian comes first in the font stack because it covers only Georgian characters and has no fallbacks, so all other text uses Google Sans Code.

## Git workflow

- Commit directly to `main` and push; don't create feature branches or open pull requests for now.
- `docs/system-design.md` is the system design doc (sources, integrations, search, architecture, deployment). It mirrors a Claude Doc; keep the two in step when changing either.
