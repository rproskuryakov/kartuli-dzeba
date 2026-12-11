# Design plan

Date: 2026-12-11. Based on `~/Downloads/kartulidzeba-review-and-competitors.md` (the review), checked against the code. Articles ("Guides") are out of scope for now; see "Left out".

## 1. What the review gets right, and what the code says

I checked each of the review's problems against the repository. Competitor claims are taken from the review as written; I did not re-open those sites.

| Review item | In the code | Verdict |
|---|---|---|
| 1 Narrow list, big margins (desktop) | Three-column layout in `index.astro` / `home.css` | Plausible; needs a look at widths, not a code fact |
| 2 Flat colour squares for missing posters | `EventRow.astro`: `.im` gets `var(--g1..6)` by a hash of the id, and `EventImage` fills it when there is a picture. Cinemas and some crawled events have no picture | **True** |
| 3 Category and District collapsed | `FilterPanel.astro`: both are `<details class="grp fold">` | **True** |
| 4 "Tickets" on every row | `EventRow.astro`: `a.bk` on every non-sold-out row | **True** |
| 5 Long titles wrap on phones | Not checked | Open |
| 6 Name spelled inconsistently ("kartuli dzieba", "Tip" vs "Tip me") | `SITE_NAME = 'kartuli dzieba'` in `config.ts`, repeated in 6 files; the domain, repo and docs say "kartulidzeba" | **True**; also a naming decision (see 5) |
| 7 Page text repeats the fact block | `events/[id].astro` prints `eventSummary(event)` as the body paragraph, then the `dl.event-facts` block with the same facts. The same string is the meta description | **True** |
| 8 Wrong type label (market tagged Music) | Category comes from a source-to-ours map in `store.py`; unmapped or coarse source categories produce it | **True as a data issue**, not a design one |
| 9 Description ends in "…" with no "read more" | `clean_description` cuts at a limit | **True** |
| 10 No map link, venue page, related events, share | None exist; `events/[id].astro` ends after the actions | **True** |
| 11 Icon-only calendar button | `AddToCalendar.astro`; Google link and `.ics` exist (`calendar.ts`) | Partly: two outputs exist, the label is the problem |
| 12 "Free" matches 1 event | A data fact: crawled sources rarely report free events | Not a design problem; hide or demote the option when its count is tiny |
| 13 Featured strip not obviously curated | Live mode: Studio-featured events first, then `pickFeatured` fills up to five with the soonest that have pictures | **True**; it is automatic by design |
| 14 `Event` markup unverified | `eventJsonLd` is on every live event page, and Search Console reported on its fields | **Resolved** |

Corrections to the review's picture of the site: the featured strip holds five, not three. The EN / KA / RU menu does translate (`src/scripts/i18n.ts`, `i18n-dict.ts`); `CLAUDE.md` still calls it a mockup and should be updated. There are now 10 districts with Samgori.

Where the review is strongest: the competitor findings on day strips, situation tags, trust signals and event-page completeness. Where to be careful: it says "no competitor has plain-language search"; that is our edge, so the plan protects it rather than diluting it with more controls.

## 2. Principles

1. **Phone first.** Every change is judged at 390 px with touch: 40–44 px targets, 16 px search input.
2. **Search stays the front door.** New navigation (day strip, category chips) is a shortcut into the same `Filters` state, never a second system.
3. **Decide, then go.** The list answers "what, when, where, how much" in one glance; the event page answers "is it for me, and how do I get there".
4. **Be honest about data.** Say when it was updated and where it came from; do not decorate events we know little about.
5. **Keep the cost low.** One new typeface at most; no new runtime dependency. Colours stay as CSS variables with the existing contrast rules.

## 3. The plan

Four phases, each shippable on its own. Sizes are rough: S under half a day, M about a day, L several days.

### Phase 1: Clean-up (all S)

1. **Whole row is the link; drop the per-row "Tickets"** (`EventRow.astro`). Keep "Sold out" only when true. The booking link moves to the preview panel and event page, which already have it. Check that `search-ui.ts` still opens the preview on row tap on phones.
2. **One site name.** Decide the spelling (see 5), set it once in `config.ts`, and use it everywhere (masthead, footer, titles, i18n strings). "Tip me" in both the header and the phone bar.
3. **Event page text.** Stop printing `eventSummary` as the body. Show the real description when there is one, with "Read more" past about 400 characters. Without a description, show nothing rather than a generated sentence. Keep `eventSummary` for the meta description only.
4. **Category label fix at the source.** List the source categories that map too coarsely (start with the Christmas market case) in `CATEGORY_MAP` or add a source-title rule; this is ingest work, tracked here because it shows up as a design bug.
5. **Hide near-empty options.** An option whose count is 0 is already inert; add: a Price option with fewer than 3 events stays visible but sorts last, so "Free" is not the first thing offered.

### Phase 2: Navigation and the list (M each)

1. **14-day strip with counts** above the list, replacing the Today / Tomorrow / This weekend row. Days with nothing are greyed. It sets the same `when` filter (`toggle` in `filters.ts`), using `facetCount` per day. "This weekend" and "Pick a date" stay as two extra chips at the end. Mobile: horizontal scroll, snap, current day first.
2. **Category chips above the list** (Music, Theatre, Film, Family, Talks and the like), as one scrollable row under the strip, multi-select, with counts. They set `cat`. The collapsed Category group in the panel stays for the full list; District stays collapsed in the panel (it is a refinement, not a first choice).
3. **Poster fallback tile.** When there is no picture, `EventRow` and `EventCard` draw a tile in the category colour with the category icon and the title's first letter, instead of a hashed grey-ish square. Cinemas without art, and all crawled events without pictures, benefit. Colours come from variables, with 4.5:1 text contrast.
4. **List header line:** "Updated 08:17, 471 events" using the crawl time (`last_seen_at`), with a link to a Sources page.

### Phase 3: Event page and trust (M–L)

1. **Facts first.** Reorder the page: poster, title, one fact block (When, Where with a map link, Price, Type), then the booking button naming the seller ("Tickets on tkt.ge"), then the description.
2. **Map and directions link** from venue and coordinates (`lat`/`lng` are stored; they need passing through `TbilisiEvent`). A plain Google Maps link first; no embedded map.
3. **Calendar as a labelled menu:** "Add to calendar" with Google, Apple / Outlook (`.ics`). Both outputs exist already.
4. **Share button** using the Web Share API, falling back to copy-link.
5. **"Also that day" and "Similar events"** at the end: up to five, same day or same category, from the embedded feed. Reuses `searchEvents`; no new data.
6. **Last checked** next to the booking button, from `last_seen_at`. Add `checkedAt` to `TbilisiEvent` (optional).
7. **Sources and terms page** (`/sources`): where listings come from, how often they refresh, what "booking link" means, how to report a mistake or submit an event. Linked from the footer and the list header line. Add it to `sitemap.xml.ts` and use `<Seo>`.
8. **Photo credit line** when the source gives one. Only if the crawlers can read it; otherwise skip.

### Phase 4: Identity and situation filters (L)

1. **Situation tags** (English-friendly, With kids, Fine to come alone, Date night, Rainy day). Start by deriving from category and keywords, show only the ones with enough events, and add them as a fourth panel group and as search phrases (add to `SUGGESTED_PHRASES` and make the parser understand each; a test enforces this). Needs a short design of how to correct them by hand in Sanity.
2. **Visual identity.** One serif for headings that covers Latin, Cyrillic and Georgian (see decision 4), pairing with Noto Sans Georgian, a warm background tone and one accent, applied through the existing CSS variables, keeping the sans for data rows. Prototype on the home page and one event page in light and dark before rolling out.
3. **Venue pages** (address, map, upcoming events), generated like district pages from the feed. Needs venue matching to be reliable first (`venues.py`); do not start before duplicate venue names are merged.
4. **Telegram digest** (Monday: the week; Thursday: the weekend). Not a design task, but a distribution channel the plan depends on; scope separately.

## 4. Order and dependencies

- Phase 1 first: it removes the most visible roughness for the least work and changes no behaviour of search.
- Phase 2 item 1 (day strip) and item 2 (category chips) depend on `facetCount` being cheap to call per day; check performance on the 470-event feed before building.
- Phase 3 item 6 needs `last_seen_at` in the feed query (`EVENTS_SQL` in `feed.ts`) and the field on `TbilisiEvent`.
- Phase 3 item 2 needs `lat`/`lng` in the feed query. Both changes are additive.
- Phase 4 items depend on data work (tags, venue matching), so they should not block earlier phases.

## 5. Decisions (made 2026-12-11)

1. **Name:** "kartuli dzieba", with the Georgian form ქართული ძიება always beside it, on every screen size. The domain kartulidzeba.app was bought by mistake; the name on the site stays "kartuli dzieba". Set once in `config.ts` (`SITE_NAME`, `SITE_NAME_KA`).
2. **Audience:** English first. The default language is English; "English-friendly" is the first situation tag; copy is written in English and translated, not the other way round.
3. **Money:** tips, and affiliate links in the featured section. So the booking button and seller name matter most on featured cards and the event page; per-row ticket links do not (Phase 1 removes them). Affiliate links need a visible disclosure near the featured strip.
4. **Fonts:** more than one family is allowed, but every font must cover Latin, Cyrillic and Georgian (English, Russian, Georgian). That rules out most display serifs, which have no Georgian. Candidates to check glyph by glyph before choosing: Noto Serif (and Noto Serif Georgian), and other families that ship all three scripts. The current Noto Sans Georgian + Inter pairing stays for data rows.

## 6. How we will know it worked

- Row tap to event page rate, and to booking click, before and after Phase 1.
- Share of sessions that use the day strip or a category chip versus typing, after Phase 2 (confirms the shortcuts help without hurting search).
- Event-page bounce and booking click rate after Phase 3.
- Lighthouse mobile and the 390 px check after every phase: no regressions in tap targets or layout shift.

The site already loads `Analytics.astro`; check which events it records before adding any.

## 7. Growth, SEO and community (added 2026-12-11)

Input: a growth and SEO analysis pasted into the conversation. I checked what the site and code can confirm; claims about other sites (the Expat Community's subscriber count, Reddit, Instagram habits) are not verified, and the "new sources" it mentions from an earlier answer are not in this conversation.

### 7.1 What holds up, and what I found

| Claim | Finding |
|---|---|
| 489 URLs in the sitemap | 488 now: 470 events, 10 districts, 6 categories, home, submit. Matches |
| AI crawlers are welcome, `llms.txt` and `events.json` exist | True (`robots.txt.ts` names 8 bots) |
| Event pages are thin copies of seller text | Partly. Crawled descriptions are the sellers' own words. Phase 1 now shows them instead of a generated sentence, but the page is still mostly facts. Real original text is the gap |
| Past events leave dead pages | **True and worse than described.** Pages are built from the upcoming feed only, so an event's page disappears (404) once it ends, and Google keeps the old URL until it drops it. Needs handling (7.2 item 1) |
| Only the "summary" Twitter card on the home page; no per-event og:image | True for events without a source picture: `Seo.astro` sets `og:image` only when the event has an image URL. Cinemas and some crawled events have none, so shares show no picture. A generated share image would fix it |
| Cloudflare challenged a plain request | **Not reproduced.** A plain curl and the Telegram, WhatsApp, Facebook and Twitter bots all got 200 on an event page. Their fetch tool's IP was probably challenged. Still worth a look at the zone's bot-fight settings |
| Non-www redirect | `kartulidzeba.app` and `www.kartulidzeba.app` both answer 200 with no redirect. The canonical tag points at www, which limits the damage, but a 301 is cleaner |
| "Going" button with Telegram login | Conflicts with the MVP rule of no accounts. Parked until there is demand |
| Georgian and Russian versions for SEO | The EN / KA / RU switch is client-side only, so search engines index English only. Real language URLs and `hreflang` are a larger job; later |

### 7.2 Plan

**Now (small, mostly outside the visual redesign)**
1. **Past events:** keep building pages for events that ended in the last 30 days, with an "This event has ended" notice and links to similar upcoming events (reuses Phase 3's "similar events"). Beyond 30 days let them 404.
2. **301 non-www to www** (a Cloudflare redirect rule, no code).
3. **Share image per event:** a generated card (title, date, venue, category colour) used as `og:image` when there is no picture; also fixes the home page card. Needs an image-generation step at build time; scope before starting.
4. **Search Console and Bing:** submit the sitemap, run the Rich Results Test on one event page, and watch the warnings I fixed earlier (organizer and offers) clear.
5. **Link the Telegram channel** @kartulidzeba from the footer and the header menu (a "Follow" item beside "Tip me").

**Telegram (started today)**
6. **Bot that posts to @kartulidzieba:** a daily "tonight" post and a Thursday "this weekend" post, built from the site's own `events.json` so every link is valid. Code is in `scripts/telegram-digest.ts` and `src/lib/digest.ts`; the schedule is `.github/workflows/telegram.yml`. It posts only when the bot token and channel are configured.
7. **Curated picks:** once a week, a person adds a line on who each pick suits (first-timers, solo, no Georgian needed). The `placement: featured` Studio documents are the natural place; the digest should prefer them.

**Content and pages (after Phase 2)**
8. **"This weekend" and "Tonight" pages**, plus month pages ("Tbilisi events December 2026") and category-by-district combinations. These are relative to today, so the site must be rebuilt daily. Deploys are manual today; a scheduled GitHub Action that builds and deploys (needs a Cloudflare API token secret) is a prerequisite.
9. **Original text:** venue pages (Phase 4), a language note on each event (English, Georgian, no language needed), and a few evergreen guides. The guides are the Articles work that is parked for now.
10. **Organiser pages and a "listed on kartuli dzieba" badge** as a submissions growth loop. Needs an organiser field the site already stores for biletebi events.

**Sources**
11. The analysis suggests adding tbilisievents.ge, calendar.ge and an expat Telegram channel as sources. Those are other aggregators or chat feeds: their listings are someone else's curation, and each needs its terms and robots rules read first. Prefer primary sources (venues, organisers, free-event hosts) and ask owners for a feed. Each would be its own adapter in `ingest/`.

**Promotion (not code):** post the weekly digest in English-language Tbilisi chats where the rules allow it; QR flyers in hostels and coworking spaces; tell each organiser their event is listed; offer an embeddable "this week" widget in exchange for a link.

**Measure:** weekly Telegram subscribers, link clicks from the channel, submissions, returning visitors. Do not build a forum until people ask for one.

## 8. Left out

- **Guides / articles.** Parked, as asked. The review's article ideas (weekend picks, seasonal guides, venue guides) remain in the review file; Phase 4's venue pages and the Telegram digest are the natural hubs for them later.
- **Performer pages, resale prices and seller comparison** (mertskhali.ge, soon.ge): need data we do not have.
- **Accounts, saved events, reminders:** out of the MVP, as in `CLAUDE.md`.
