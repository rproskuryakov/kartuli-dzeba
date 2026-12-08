# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

A mockup of an events listing for Tbilisi with a natural-language search bar. Astro 7 + TypeScript (strict), one static page. There is no backend: all data comes from fixtures.

## Commands

- `npm run dev`: dev server. Astro 7 runs it as a background daemon and prints the URL; it moves to the next free port if 4321 is taken. Stop it with `npx astro dev stop`.
- `npm run build` / `npm run preview`: static build to `dist/`.
- `npm run check`: type-check (`astro check`), including `.astro` files.
- `npm test`: runs `src/**/*.test.ts` with Node's built-in test runner and native TypeScript type stripping, with no bundler or test framework. Run one test with `node --test --test-name-pattern="weekend" src/lib/search.test.ts`.

Because the tests run under Node's type stripping, code under `src/lib` and `src/data` must use only erasable TypeScript (no enums, namespaces or constructor parameter properties) and import with explicit `.ts` extensions.

## Architecture

- `src/data/events.ts`: fixture events, the category and district vocabularies, and `MOCK_NOW`. The app's clock is fixed at `MOCK_NOW`, not the real time, so relative queries ("tonight", "this weekend") always resolve against the fixtures. When you add fixtures, keep their dates around that moment.
- `src/lib/search.ts`: the "intelligent" search, all rule-based. `parseQuery` runs ordered regex rules over the query (when → time of day → price → district → category → multi-word synonyms), blanking each match out so later rules skip it; any words left over become free-text terms. Each recognised piece becomes a `Chip` that records its character spans in the raw query, which is how `removeChip` edits the input text. `searchEvents` applies the structured filters strictly, then scores the terms against weighted fields (exact > prefix > Levenshtein). If no event matches every term, it falls back to events matching any term and sets `relaxed`.
- All times are Tbilisi time (UTC+4, no DST), computed with a fixed offset in `search.ts` and with `timeZone: 'Asia/Tbilisi'` in `format.ts`. A "day" in a date filter runs until 05:00 the next morning, so late-night events count for the evening they start.
- `src/pages/index.astro` renders every card at build time. Its client `<script>` imports the same `search.ts` and `EVENTS` and only shows, hides and reorders the existing card elements. It does not render cards itself. The query is kept in `?q=`.
- Styles are in `src/styles/global.css` (global, not scoped, because the script creates the chip elements). The look follows AstroPaper's light theme (one accent colour, Google Sans Code, dashed links); keep it light-only. Fonts load through Astro's Fonts API (`astro.config.mjs`): Noto Sans Georgian comes first in the font stack because it covers only Georgian characters and has no fallbacks, so all other text uses Google Sans Code.

## Git workflow

- Commit directly to `main` and push; don't create feature branches or open pull requests for now.
- `docs/system-design.md` is the system design doc (event sources and ingestion notes so far).
