# kartuli-dzeba

An events listing for Tbilisi with a search bar that understands plain phrases such as "jazz tonight in Vera" or "free this weekend".

The site is a working mockup: one static Astro page that runs on invented fixture events. Separately, `src/ingest/` holds adapters that collect real events from Georgian ticketing sites. They are not wired into the site yet. The plan for connecting them is in [docs/system-design.md](docs/system-design.md).

## Features

- **Natural-language search.** Rule-based, with no AI service. It recognises dates ("tonight", "this weekend"), times of day, prices ("free", "under 30 lari"), districts and categories, and turns each into a removable chip. Leftover words are matched with typo tolerance. Suggestions complete the phrase as you type.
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
| `npm test` | Run all tests (`src/**/*.test.ts`) with Node's test runner |
| `npm run check` | Type-check, including `.astro` files |
| `npm run images:placeholders` | Draw placeholder images for events whose image file is missing |
| `npm run db:up` | Start the local Postgres in Docker and wait until it is ready |
| `npm run db:psql` | Open a psql shell on it |
| `npm run db:down` | Stop it; the data stays in a Docker volume |

The app's clock is fixed at `MOCK_NOW` in `src/data/events.ts`, so "tonight" and "this weekend" always find fixture events, whatever today's date is.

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
  ingest/             source adapters for real events (not used by the site yet)
  styles/global.css
db/init/              Postgres schema, applied when the local database is created
docs/system-design.md event sources, integrations, architecture and deployment
```

## Collecting real events

Each adapter turns one site's pages into the same record shape (`SourceEvent` in `src/ingest/types.ts`). There is one record per showtime, with times in Tbilisi time and titles in Georgian and English.

| Source | Adapter | How it reads the site |
| --- | --- | --- |
| [biletebi.ge](https://biletebi.ge) | `src/ingest/biletebi.ts` | Plain HTTP. Category sitemaps list the event pages, and each page embeds its data in its Next.js payload. |
| [tkt.ge](https://tkt.ge) | `src/ingest/tkt.ts` | Show pages are filled in by JavaScript, so they go through a headless browser (Cloudflare Browser Run by default). The adapter reads the page's public schema.org data and never calls tkt.ge's private API. |

```ts
import { crawlBiletebi } from './src/ingest/biletebi.ts';
import { browserRunRenderer, crawlTkt } from './src/ingest/tkt.ts';

const biletebi = await crawlBiletebi({ categories: ['concerts'], maxPages: 10 });

const tkt = await crawlTkt({
  render: browserRunRenderer({ accountId: '<cloudflare account id>', apiToken: '<token>' }),
  categories: ['opera', 'theatre'],
});
```

The crawlers wait a second between requests by default and skip pages that fail rather than stopping. They use only `fetch`, so the same code runs in Node and in Cloudflare Workers. Before running them on a schedule, check the open questions in the design doc. The most important is whether the sites' terms allow automated collection or whether a partner feed is needed.

## Status

- The site uses invented events only. Venues are real Tbilisi places, but the events, lineups and prices are made up.
- The language menu (EN / KA / RU) and the "Tip me" links are placeholders.
- Planned: crawlers and the site on Cloudflare Workers, events in a cloud Postgres searched with its full-text search, Gemini to turn search phrases into filters, and Sanity for curated events. Today's rule-based search stays as the fallback. See [docs/system-design.md](docs/system-design.md).

## License

[MIT](LICENSE)
