# kartuli-dzeba — System Design

## Event sources

The two national ticketing platforms, [biletebi.ge](https://biletebi.ge/en) and [tkt.ge](https://tkt.ge/en), are the backbone. They sell tickets for most paid concerts, theatre, opera and sport in Tbilisi. Aggregators, venue sites and community platforms fill the gaps: niche music, meetups and free events. Pages were opened on 2026-12-08. Rows marked unverified were not checked, and Resident Advisor blocked the request.

| Source | Type | Coverage | Languages | Access notes |
| --- | --- | --- | --- | --- |
| [biletebi.ge](https://biletebi.ge/en) | Ticketing platform | Concerts, theatre, cinema, circus, sport, museums, kids, transport | KA, EN | robots.txt allows event pages; sitemap at /sitemaps/sitemaps.xml; iOS and Android apps |
| [tkt.ge](https://tkt.ge/en) | Ticketing platform | Concerts, theatre, opera, sport, festivals, kids, cinema, conferences, museums, transport | KA, EN | robots.txt allows event pages; sitemap at /sitemap.xml; show pages render client-side and need a headless browser |
| [fomocinema.ge](https://fomocinema.ge) | Cinema | Independent and cult film screenings (FOMO Cinema, Tbilisi) | EN | robots.txt allows all; each screening is schema.org `ScreeningEvent` JSON-LD on the home and film pages; crawled daily |
| [cavea.ge](https://cavea.ge) | Cinema chain | Mainstream film screenings at Cavea's Tbilisi cinemas (also Batumi, dropped) | KA, EN | robots.txt allows movie pages (not /api/ or /booking/); each movie page's JSON-LD has an `Event` per showing; crawled daily |
| [yolo.ge](https://yolo.ge/en) | Curated listings + gift store | Weekly top 10 across concerts, nightlife, theatre, festivals, sport | EN, KA, RU | Links out to tkt.ge and biletebi.ge for tickets; sitemap at /sitemap.xml |
| [allevents.in/tbilisi](https://allevents.in/tbilisi) | Aggregator | Page claims about 210 events across music, parties, business, festivals, tech, kids | Mostly KA, some EN | Numeric event IDs; robots.txt sets a 10 s crawl delay for ClaudeBot |
| [Songkick](https://www.songkick.com/metro-areas/28943-georgia-tbilisi) | Concert aggregator | International touring acts; 4 upcoming listed | EN and others | API needs a partnership agreement and licence fee, per Songkick's [developer page](https://www.songkick.com/developer) and [JamBase](https://data.jambase.com/compare/songkick) |
| [Yandex Afisha](https://afisha.yandex.ru/tbilisi) | Aggregator | Large concerts | RU | Useful for the Russian-speaking audience |
| [Meetup](https://www.meetup.com/find/?location=ge--Tbilisi) | Community platform | Expat socials, language clubs, brunches | EN | Free events missing from ticketing sites; some listings are online or elsewhere |
| [Tbilisi Opera and Ballet Theatre](https://opera.ge) | Venue site | Opera, ballet, orchestra, choir | KA, EN | Full season playbill; tickets via tkt.ge |
| [Bachtrack](https://bachtrack.com/city/tbilisi) | Classical aggregator | Classical, opera, dance | EN and others | No upcoming Tbilisi events seen on 2026-12-08 |
| [Resident Advisor](https://ra.co/events/ge/tbilisi) | Club listings | Techno and club nights (Bassiani, KHIDI) | EN | Returned HTTP 403; robots.txt blocks ClaudeBot, GPTBot and CCBot by name |
| Tbilisi City Hall (tbilisi.gov.ge) | Municipal | City festivals: Tbilisoba, New Year programme, public concerts | KA, EN | Unverified; [Georgia Today](https://georgiatoday.ge/tbilisoba-2026-to-bring-two-days-of-concerts-food-and-cultural-events-across-tbilisi/) says City Hall publishes the Tbilisoba programme on "its official website", without naming the address |
| [tbilisievents.ge](https://tbilisievents.ge/) | Calendar | Today, this week and weekend views with prices and venues | EN | Found 2026-12-11 by web search; not opened. robots.txt and markup unchecked |
| [events-ge.com](https://events-ge.com/en/tbilisi/events) | Poster and calendar | 2026 concerts and events at Spacehall, Elektrowerk, Salaridze Concert Hall and others, with ticket links | EN | Found 2026-12-11; not opened. robots.txt unchecked |
| [tiksit.com](https://www.tiksit.com/) | Ticketing platform | Events across Georgia and the South Caucasus; also restaurant bookings and railway seats | EN | Found 2026-12-11; not opened. May overlap tkt.ge and biletebi.ge |
| [Bandsintown](https://www.bandsintown.com/c/tbilisi-georgia) | Concert aggregator | Concerts and club nights at Mechanica, Spacehall, King David | EN | Found 2026-12-11; not opened. API terms unchecked, likely the same licensing problem as Songkick |
| [Oazis](https://oazis.app/en/whats-on/tbilissi/tonight) | Nightlife guide | Club and party nights, such as Bassiani | EN | Found 2026-12-11; not opened. Could stand in for Resident Advisor |
| [@georgiaafisha](https://t.me/s/georgiaafisha) (Афиша.Грузия / Afisha.Georgia) | Telegram channel | Daily and weekend roundups of Tbilisi events with time, price in lari and venue | RU | Public `t.me/s/` page readable without an account; links to yolo.ge, so it overlaps that source. [TGStat](https://tgstat.com/channel/@georgiaafisha) has its stats. Terms unchecked |
| Venue sites: Bassiani, KHIDI, Mechanica, Spacehall, Elektrowerk, Rustaveli National Theatre, Liberty Theater, Salaridze Concert Hall, The Art Cinema, Dinamo Arena | Venue sites | Club nights, theatre, concerts, film, football | KA, EN | Names surfaced in listings on 2026-12-11; no addresses or markup checked. Look for schema.org JSON-LD, as on FOMO Cinema and Cavea |
| [calendar.ge](https://calendar.ge/en/in/georgia/tbilisi) | Events calendar | Concerts, polyphony and choirs, opera and ballet, theatre, markets, nightlife, wine, film, kids, conferences; Georgian events abroad too | EN, KA, RU | robots.txt allows event pages (blocks /api/, /go/, accounts); sitemap at /sitemap.xml with about 360 English event pages; each page has a schema.org `Event`. Crawled daily (see Integrations) |
| [mertskhali.ge](https://mertskhali.ge/en/events/city/tbilisi) | Ticketing and listings | About 434 events, mostly concerts and theatre, with tickets | EN, KA | Suggested by Perplexity on 2026-12-11; seen in search results only, not opened. robots.txt and terms unchecked |
| [Keen](https://keen.events/en/tbilisi/) | Aggregator | About 430 events, with a today and tomorrow view | EN | Suggested by Perplexity on 2026-12-11; seen in search results only, not opened. robots.txt and terms unchecked |
| [My Tbilisi](https://mytbilisi.ge/events) | City portal | Festivals, exhibitions, markets and city events; fills part of the City Hall gap | EN, KA | robots.txt allows event pages (blocks /admin and /my-tbilisi). About 35 event pages linked from /events, each with a schema.org `Event` that has dates only. Crawled daily as all-day events (see Integrations) |
| [events.tbiliseli.com](https://events.tbiliseli.com/) | City events calendar | About 350 current events: concerts, parties, lectures, exhibitions, swaps, markets and charity events, in Russian, Georgian and English as the organiser wrote them | RU, KA, EN | robots.txt allows event pages; sitemap at /sitemap.xml; each page has a schema.org `Event`. Crawled daily (see Integrations) |
| [Tsnobari](https://tsnobari.ge/en/live-music) · [Happening Next](https://happeningnext.com/tbilisi) | Venue, aggregator | Live music and jazz with tickets; live music and other events | EN | Suggested by Perplexity on 2026-12-11; seen in search results only, not opened. robots.txt and terms unchecked |
| [Techno Airlines](https://www.technoairlines.com/events/tbilisi) · [Rave Connects](https://www.raveconnects.com/festivals/city/tbilisi) · [Clubber](https://www.clubber.agency/en/events/tbilisi/) · [TechnoBeatsCloud](https://technobeatscloud.com/en/events/georgia/tbilisi) | Electronic-music aggregators | Club nights and festivals (Techno Airlines: 28 upcoming; Rave Connects: 27 across 12 venues) | EN | Suggested by Perplexity on 2026-12-11; seen in search results only, not opened. robots.txt and terms unchecked. Could stand in for Resident Advisor |
| [Atinati](https://www.atinati.com/events) · [TBC Concept](https://tbcconcept.ge/en/events) · [Teatri.ge](https://teatri.ge/teatris-sivrtse/en) | Venue and theatre sites | Events at Atinati and TBC Concept; theatre listings | EN, KA | Suggested by Perplexity on 2026-12-11; seen in search results only, not opened. robots.txt and terms unchecked |
| [@tbilisi_expat_community](https://t.me/s/tbilisi_expat_community) · [@English_Events_Tbilisi](https://t.me/English_Events_Tbilisi) | Telegram channels | English-language events: day-by-day schedules (about 2.3K subscribers); educational events for kids, teens and adults (173) | EN | Suggested by Perplexity on 2026-12-11; seen in search results only, not opened. robots.txt and terms unchecked. Public `t.me/s/` page readable without an account. Best fit for the English-speaking newcomer audience |
| [@tbilisi_afisha](https://t.me/s/tbilisi_afisha) · [@tbilisiifm](https://tgden.com/ru/channel/tbilisiifm) | Telegram channels | Quizzes, yoga, board games, mafia nights (about 2.3K subscribers); general afisha (about 1.4K) | RU | Suggested by Perplexity on 2026-12-11; seen in search results only, not opened. robots.txt and terms unchecked |
| [@tbilisidance](https://telemetr.me/content/tbilisidance) · [@charityeventstbilisi](https://tg.me/charityeventstbilisi/11116?tr=en) | Telegram channels | Salsa, kizomba and bachata; charity events | RU, EN | Suggested by Perplexity on 2026-12-11; seen in search results only, not opened. robots.txt and terms unchecked. The charity channel recommends other listing sources |
| Telegram, Facebook, Instagram | Social channels | Underground parties, pop-ups, expat events | KA, RU, EN | Unverified; the Telegram channels above are the only ones found, and channels come and go |

Two candidates were checked and dropped: [cbw.ge](https://cbw.ge/category/events) publishes business news rather than a calendar, and [In Your Pocket](https://www.inyourpocket.com/tbilisi) is a city guide with no event listings.

## Ingestion notes

Start with biletebi.ge and tkt.ge. Both publish sitemaps that robots.txt allows, and together they cover most paid events. Access depends on the client. On 2026-12-08 both sitemaps returned 200 from a home connection, while a cloud sandbox got Cloudflare 403s from biletebi.ge, and tkt.ge refused bare curl but served a browser User-Agent. Test from the pipeline's own IP before relying on them. Add the other sources in tiers once the pipeline handles merging events that appear on more than one site.

| Tier | Sources | Method | Main risk |
| --- | --- | --- | --- |
| 1 | biletebi.ge, tkt.ge, events.tbiliseli.com, calendar.ge, mytbilisi.ge, tbilisievents.ge, tsnobari.ge, mertskhali.ge, Keen, Happening Next, engineer-history.com | Sitemap crawl + event page parse, daily | Markup changes; tkt.ge needs JS rendering |
| 2 | allevents.in, Meetup, opera.ge, Songkick | Page parse | Crawl delay; mixed-language titles |
| 3 | Yandex Afisha, yolo.ge, Bachtrack, events-ge.com, tiksit.com, Bandsintown, Oazis | Page parse, weekly | Mostly overlaps tiers 1–2; robots.txt and terms unchecked for the last five |
| 3 | electronic-music aggregators | Page parse, weekly | Overlap with tiers 1–2; robots.txt and terms unchecked |
| 3 | Venue sites (clubs, theatres, halls, Art Cinema, Atinati, TBC Concept, Teatri.ge, Tsnobari) | JSON-LD where present, else page parse | One spider per venue; check for structured data first |
| 4 | Telegram (@tbilisi_expat_community and @georgiaafisha first), Facebook, Instagram, City Hall | Manual curation or user submissions; @georgiaafisha is read by `telegram.py` into Sanity drafts, like the news watcher | Few stable channels; platform terms restrict scraping |
| Excluded | Resident Advisor | None | Blocks AI crawlers by name in robots.txt |

- **Looked at and not built (2026-12-11).** Oazis is a wine shop and has no events. opera.ge sells through tkt.ge, which is crawled. Meetup's terms forbid scraping. yolo.ge has no structured data: its 18,000 poster pages are HTML only and mostly old.
- **Duplicates are common.** On 2026-12-08 the TAEMIN concert (9 Dec, Tbilisi Sports Palace) appeared on biletebi.ge, yolo.ge and Yandex Afisha. Merge on venue + start time + normalised title.
- **Titles come in three scripts.** Georgian, Latin and Cyrillic versions of the same event need transliteration before matching.
- **Venues need a canonical list.** "Sports Palace" and "Sport Palace" are the same venue on different sites. Until there is one, the site merges listings from two sellers only on an identical start time and title (English or Georgian, ignoring case and punctuation), and a few venues' districts are hard-coded in `src/data/db-events.ts`.
- **The sites list the whole country.** The pipeline drops events outside Tbilisi (coordinates, then address, then other city names in the venue or title). On 2026-12-10, about one session in five from biletebi.ge was elsewhere (Batumi, Ozurgeti, Zugdidi, Gori).
- **Zero is not free.** biletebi.ge reports a minimum price of 0 for events that are sold out or whose sales have not opened; the crawler stores that as unknown.

Open questions:

- [ ] Do the terms of service of tkt.ge and biletebi.ge permit automated collection, or is a partnership or affiliate feed needed?
- [ ] Can Telegram be read automatically? Checked 2026-12-11 with plain HTTP and no login: `t.me/s/<channel>` returned 200 for @georgiaafisha, @tbilisi_expat_community and @tbilisi_afisha, each with 11–16 recent posts and timestamps, and older posts through `?before=<post id>`. t.me has no robots.txt (404). Posts are free text, so a reader would need Gemini or rules to extract date, venue and price, and would save drafts to Sanity like the news watcher. Telegram's terms on automated reading are unchecked.
- [ ] Which Telegram channels and Facebook groups are active enough to curate? (candidates: @tbilisi_expat_community, @georgiaafisha, @tbilisi_afisha; more via the directories [TeleGid](https://telegid.me/collections/afisha-tbilisi) and [telegram-groups.com](https://www.telegram-groups.com/tbilisi-telegram-channels/))
- [ ] Does the Meetup source include [Real Talk Tbilisi](https://www.meetup.com/real-talk-tbilisi/) (1,230 members)? [Globe Quest](https://www.globequest.app/relocate/tbilisi/meet-people) lists 11 more Tbilisi groups
- [ ] Do the robots.txt and terms of tbilisievents.ge, events-ge.com, tiksit.com, Bandsintown and Oazis allow collection?
- [ ] Is a news keyword watcher enough for City Hall events, or do they need manual curation?

## Official and news sources

Tbilisi City Hall publishes no feed: /rss and /feed on [tbilisi.gov.ge](https://tbilisi.gov.ge) return 404. Its events reach people through the news. The realistic approach is a keyword watcher over news feeds and pages, with each hit confirmed on the City Hall site. Starting keywords: "Christmas tree", "New Year Village", "First Republic Square", "Tbilisoba".

| Source | Feed (checked 2026-12-08) | Use |
| --- | --- | --- |
| [Tbilisi City Hall](https://tbilisi.gov.ge) | None; /rss and /feed return 404 | Page watch; source of truth for confirmation |
| [Georgia Today](https://georgiatoday.ge) | /feed/ is broken (500, now HTML); the WordPress REST API `/wp-json/wp/v2/posts` works and is what the watcher reads | Covers City Hall events such as the tree lighting and Tbilisoba |
| [1tv.ge](https://1tv.ge) | Its RSS feed and REST API are stale (nothing newer than mid-2026), so the watcher parses the Georgian front page: `/news/<slug>/` cards with a title and a Tbilisi-time date; about 70 latest articles per fetch. Access varies by client (200 from a home connection, a Cloudflare challenge from a cloud sandbox) | Public broadcaster; reports City Hall events in English |
| [Interpressnews](https://www.interpressnews.ge/en/) | /en/feed returns HTML, not RSS; the watcher parses the /en/, /ka/ and /ru/ front pages (about 50 articles each, with a Tbilisi-time date; the newest say "Now" and get none) | Georgian, English and Russian news |
| [Business Insider Georgia](https://www.businessinsider.ge) | None; the watcher parses the front page (about 10 headlines per language, no dates) | Carries City Hall announcements |
| [newsgeorgia.ge](https://newsgeorgia.ge/feed/) | RSS | Russian-language general news; event coverage unchecked |
| [Civil.ge](https://civil.ge/feed) | RSS | Politics and civil society; weak event source |
| [georgia.travel](https://georgia.travel) | /feed returns 404 | National tourism site; festival dates |
| agenda.ge | No response or HTTP 502; unstable, not usable yet | Retry before deciding |

For example, the 2025 tree lighting (12 December, 20:00, First Republic Square) was reported by [1tv.ge](https://1tv.ge/lang/en/news/tbilisi-lights-main-christmas-tree-and-opens-new-year-village-on-december-12/). As of 2 December 2026 the 2026 date was still unannounced, per [Business Insider Georgia](https://www.businessinsider.ge/Society/capital-s-main-christmas-tree-to-be-lit-on-first-republic-square-45619?lng=eng).

## Holiday calendar

Georgian holidays live in a static table in the app, not a scraped calendar. Most are fixed dates. Orthodox Easter moves and is computed (2 May 2027); Tbilisoba is set by City Hall each year (3–4 October in 2026, per [Georgia Today](https://georgiatoday.ge/tbilisoba-2026-to-bring-two-days-of-concerts-food-and-cultural-events-across-tbilisi/)).

- **Base list:** the public holidays in Georgia's Labour Code (not yet checked against its text), plus extra days off the government declares for a single year. timeanddate lists 5 and 6 January as holidays in 2026 but not in 2027, which looks like such a one-off.
- **Cross-checks only:** [timeanddate.com](https://www.timeanddate.com/holidays/georgia/), [visit-tbilisi.com](https://visit-tbilisi.com) (month-by-month festivals) and [yell.ge](https://yell.ge) (Georgian-language feast calendar).

## Integrations

biletebi.ge works with plain HTTP: its event data is embedded in the page's Next.js payload, not in a `<script type="application/ld+json">` tag, so a search for JSON-LD tags finds nothing. tkt.ge needs a headless browser: its show pages arrive empty, and schema.org events appear only after its scripts run. Both are crawled by Python Scrapy spiders in `ingest/`, which were checked against live pages on 2026-12-08.

### Ticket platforms and aggregators

| Source | Discovery | Event data | Notes |
| --- | --- | --- | --- |
| [biletebi.ge](https://biletebi.ge/sitemaps/sitemaps.xml) | One sitemap per category, such as `/sitemaps/concerts.xml` (188 URLs, Georgian and English, `lastmod` updated daily) | In the page's Next.js payload: the app's `eventData` (every session, price range, sold-out flag) and a schema.org `Event` (first session only, missing on some pages). Times in UTC. | Spider: `ingest/` `biletebi`. No browser needed; reads `eventData` first, schema.org as fallback, and converts UTC to Tbilisi time. |
| [tkt.ge](https://tkt.ge/sitemap.xml) | One sitemap per category and language, such as `/en/concerts/sitemap.xml`, listing `/en/show/<id>/<slug>` | None in the raw HTML. After rendering: one schema.org `Event` per session, with a stable session ID in `@id`, venue address, coordinates and price. | Spider: `ingest/` `tkt`, rendering in headless Chromium (Playwright) and waiting for the JSON-LD, since the page never goes network-idle. It never calls the private `gateway.tkt.ge` API that the page itself uses. |
| [allevents.in](https://allevents.in/tbilisi) | City listing page, event URLs end in a numeric ID | schema.org `Event` with `startDate` already at +04:00 | Respect the 10 s crawl delay. |
| [opera.ge](https://opera.ge) | Playbill page | HTML only, no structured data | Ticket links point to `tkt.ge/show/<id>`, an exact join key to tkt.ge records. |
| [Meetup](https://www.meetup.com/find/?location=ge--Tbilisi) | Search page | Page parse | API access terms not checked. |
| [events.tbiliseli.com](https://events.tbiliseli.com/sitemap.xml) | `/sitemap.xml` lists the current event pages (about 350); the list page `/?all=1&lang=en` gives each card's category label | One schema.org `Event` per page as JSON-LD: start (+04:00), venue with address and coordinates, link. The page does not name its category, the list page does. Events with no venue are skipped. | Spider: `ingest/` `tbiliseli`, plain HTTP, read on every crawl. Its categories map to ours in `CATEGORY_MAP`; swaps, markets and fairs (title words in English, Russian and Georgian) become `market` whatever the site calls them. The site's own name as organiser is not stored. |
| [calendar.ge](https://calendar.ge/sitemap.xml) | `/sitemap.xml` lists every event page in English, Georgian and Russian (about 360 events); only the English pages are read | One schema.org `Event` per page as JSON-LD: start (UTC), venue with street address and city, an organiser link. The category comes from the page's visible "Category" line. The JSON-LD description is boilerplate and the price is absent, so neither is kept. | Spider: `ingest/` `calendarge`, plain HTTP. Only events whose city is Tbilisi and that have a start time are kept: the calendar also lists Georgian acts abroad and in Batumi, and holidays with a date but no hour. No coordinates, so venues get theirs from `venue_geo.json`. Its categories map in `CATEGORY_MAP`. |
| [mytbilisi.ge](https://mytbilisi.ge/events) | `/events` links about 35 event pages (the sitemap also lists the guide's other pages, which are not read) | One schema.org `Event` per page as JSON-LD with a start and end date but no time, no price and no coordinates; the meta description and `og:image` are the guide's own and are kept. | Spider: `ingest/` `mytbilisi`, plain HTTP. Dates-only events are stored as all-day events: `all_day` is set, `starts_at` is 05:00 Tbilisi time on the first day (where the site's day begins) and `ends_at` is 23:59 on the last, so a run stays listed until its last day, and the card shows "All day" or "until <date>" instead of a time. Evergreen entries without an `Event` are skipped. The same flag is available in Sanity (`allDay` on `event`). |
| [tbilisievents.ge](https://tbilisievents.ge/) | Sitemap lists English and Russian pages; only `/events/<slug>/` English pages dated within 45 days are read | One schema.org `Event` per page (time, venue with coordinates, price). The category comes from the section pages (`/live-music/`, `/kids/`, `/theatre/`, ...) that list the event | Spider: `ingest/` `tbilisievents`. robots.txt allows everything. |
| [tsnobari.ge](https://tsnobari.ge/ka/events) | `sitemap-events.xml` lists one page per session (the Georgian URLs; the English page is read) | One schema.org `Event` per session with its ticket link in `offers`; mood keywords (`jazz`, `with-kids`) are the only category hint | Spider: `ingest/` `tsnobari`. The seller's ticket link is used as the event URL, so the sessions of a show group into one card, and a show that biletebi.ge or tkt.ge also sells merges with theirs. robots.txt blocks only admin and search URLs. |
| [mertskhali.ge](https://mertskhali.ge/en/events/2026-12) | Month hubs (`/en/events/YYYY-MM`) for this month and the next two list the events | One schema.org `Event` per page; `keywords` is the category | Spider: `ingest/` `mertskhali`. A ticket seller whose events overlap tkt.ge; the feed merges them. robots.txt blocks accounts, checkout and `/api/`. |
| [Keen](https://keen.events/en/tbilisi/) | `sitemaps/tbilisi-1.xml` lists about 460 English event pages | One schema.org `Event` per page (time, venue, performers); no category and no price | Spider: `ingest/` `keen`. robots.txt blocks only named SEO bots and `/save/`. |
| [Happening Next](https://happeningnext.com/tbilisi) | The `/tbilisi` page embeds about 20 events as a JSON-LD list | The list has dates only; each event page has the time, venue and coordinates. Pages without a clock time are left out | Spider: `ingest/` `happeningnext`. A global aggregator that copies other sources (images come from allevents.in), so quality varies. No robots.txt (404). |
| [Tbilisi Through the Eyes of an Engineer](https://ge.engineer-history.com/) | Day pages `/events/<date>` for the next 21 days list that day's departures; the tour page gives the meeting point | No structured data: the cards (time, title, tour kind, city, price, session id) and the tour page ("Место сбора:", meta description) are parsed from HTML. Batumi departures are skipped. Russian only | Spider: `ingest/` `engineerhistory`. robots.txt blocks URLs with a query string, so tour pages are fetched without the one the cards link to. Categorised as outdoors. |
| Songkick | Not integrated | — | API needs a partnership agreement and licence fee. |

### News and calendars

| Source | Integration | Output |
| --- | --- | --- |
| Civil.ge, newsgeorgia.ge | Poll RSS | Items matching the City Hall keywords become draft events in Sanity |
| Georgia Today, 1tv.ge, Interpressnews, Business Insider Georgia | Parse news listing pages | Same keyword filter and drafts |
| Tbilisi City Hall | Watch the news page for changes | An editor confirms or rejects each draft |
| Holidays | No external feed: a static table in Sanity, with Orthodox Easter computed | Holiday labels and date filters in search |

News never publishes an event by itself. It creates a draft that an editor completes in Sanity, because articles rarely give an exact time and venue.

Built so far: `ingest/src/kartuli_ingest/news.py` polls the Civil.ge and newsgeorgia.ge feeds and reads Georgia Today through its public WordPress REST API (`/wp-json/wp/v2/posts`; its RSS feed is broken), keeps items that match the keywords (English, Georgian, Russian stems) and writes each as an unpublished `event` draft in Sanity (placement `featured`, no start or venue yet), listed in the Studio under Events > From the news; it needs `SANITY_WRITE_TOKEN`. `uv run python -m kartuli_ingest.news` (`--dry-run` prints matches); the crawl workflow runs it after the spiders. After each run, drafts that look like the same story get `duplicateOfUrl` pointing at the earliest one: titles that share half their words, or two articles that name the same calendar date ("13 декабря", "December 13"), published within 3 days. That is how a Russian, an English and a Georgian report of one tree lighting end up in one group. When `GEMINI_API_KEY` is set (a repository secret in the crawl workflow), the same run asks Gemini instead, sending only the titles, the first 200 characters of each summary and the source names of the last 30 days' candidates, and falls back to those rules if the call fails. Either way it only labels: nothing is deleted or rejected. 1tv.ge, Interpressnews (English, Georgian and Russian editions) and Business Insider Georgia (English and Georgian) are read from their front pages, since none has a usable feed or API.

Telegram reader, built: `ingest/src/kartuli_ingest/telegram.py` reads the public page `t.me/s/georgiaafisha` (no login; `?before=<post id>` pages back, three pages per run). Only the weekly "WEEK EVENTS" and "WEEKEND EVENTS" roundups are parsed, by rules, since each item has a fixed layout: `12.12 | 19:00`, then `Title — Venue`, then a price. Items that ended or sit in another city (`place.py`) are dropped, and so are items a crawled event already covers: with `DATABASE_URL` set, a crawled event that starts within an hour and shares a non-generic word (4+ letters, not "club", "jazz", "bar" and the like) with the item's venue or title. On 2026-12-11 this found 4 of 17 items already on tkt.ge or biletebi.ge, and nothing wrongly. Each remaining item becomes an unpublished `event` draft in Sanity with start, venue and lowest price (placement `main`, id from channel, start, title and venue, so a repeat in a later roundup is not made again); a person checks and publishes. When `GEMINI_API_KEY` is set, Gemini (sent only the title, venue and price) fills in `categories` and, when it knows the venue's neighbourhood, `district` for the new items, and items it says are in another city are not saved; its answer is checked against our category and district lists, and if the call fails the drafts are made without those fields. On a sample of 24 items the categories looked right and it caught a Batumi museum that the city rules missed; districts were filled for 15 and are less reliable, so the person checks them. On 2026-12-11 a run read 54 posts, 26 roundups and 29 upcoming Tbilisi items. It needs `SANITY_WRITE_TOKEN`; the crawl workflow runs it after the news watcher. `uv run python -m kartuli_ingest.telegram` (`--dry-run` prints). Known gaps: an event listed on a ticket site that has not been crawled yet is not caught by the duplicate check; without a Gemini key a Batumi item with no city in its text gets through to review, and Telegram's terms on automated reading are unchecked. A second kind of channel, free text with one announcement per post, is read by Gemini: @auditoria_tbilisi, the Auditoria bookstore and cultural centre (lectures, film club, excursions). The last 21 days of posts are sent (post text and date only); Gemini says which announce an event and returns title, sessions (day, month, hour, minute), categories and price, and the code picks the year, drops past sessions and ignores anything outside our vocabularies. Each session becomes a draft at the venue "Auditoria" with no district. Without a Gemini key that channel is skipped. A first run on 2026-12-11 read 40 posts, found 9 upcoming sessions and saved 7 drafts. @tbiraving (a nightlife channel, 9.4K subscribers) is a third kind, "lineup": its weekly posts list club nights by weekday ("Thursday / Birja² // lineup / price") with no hours. Gemini returns each night's venue, headline, lineup and weekday, the code works out the date (the first such weekday on or after the post's date), and a night with no hour becomes an all-day draft (see All-day events) at the venue it names, in the nightlife category, with the lineup as its description; only the last 10 days of posts are read. The first real run on 2026-12-12 saved 10 new drafts across the three channels and left out 21 that crawled events already cover (venue names compare without superscript digits, so "Birja²" matches "Birja"). The categories Gemini may pick now include `lecture` and `tour`, which are separate from `talks`. A fourth kind, "afisha", covers listings channels with many venues, checked on 2026-12-16: @tbilisi_afisha, @tbilisi_dosug, @charityeventstbilisi, @skidki_tbilisi, @AfishaMiraTbilisi and @TbilisiDance. Gemini reads them in batches of 20 posts and also returns each event's venue and city; events outside Tbilisi or online are dropped, and an event announced by two channels (starts within an hour, same title or two shared words) is kept once. @tbilisi_expat_community is not read yet. Papers (the coworking and event space at 1 Veriko Anjaparidze St) is not read: its Telegram channel @paperkartuli is a news channel, and its public programme is in a Telegram bot (@paperstuffbot) and Instagram (papers_tbs).

Instagram reader, built (2026-12-16): `ingest/src/kartuli_ingest/instagram.py` reads the recent posts of chosen accounts through Apify's `apify/instagram-scraper` (no Instagram login; needs `APIFY_TOKEN`; billed per post, capped per run). Gemini reads each caption and up to three images, since the date is often only on the poster, and the events become `ig-` drafts in Sanity that pass the same duplicate checks and publisher as the Telegram ones. No caption text or pictures are copied. Instagram's terms forbid automated collection without permission. Trial (2026-12-17) on the 65 accounts in `tbilisi_events.csv`, last 14 days, 10 posts per account at most: 57 accounts had posts (2 do not exist, 2 are restricted, 4 returned nothing), with 376 posts read and about $1.10 of Apify credit used at the free plan's price, so a weekly run would use most of the $5 monthly credit. The dry run found 158 upcoming sessions, 73 of them already in crawled events. Some had an invented 00:00 start, so exact-midnight starts are now dropped. The saving run, which read the same posts again, found 148 sessions, left out 76 as already crawled and saved 72 drafts; `autopublish` was not run on them. Mostly new: workshops, stand-up and improv, board games, talks, markets and club nights. Still to check: dates and prices against the posts, events listed twice under different titles or times, drafts with no venue, and how often the date is only on the poster.

### Adapter contract

Every spider yields the same record (`SourceEvent` in `ingest/src/kartuli_ingest/models.py`), so the merge step never knows where an event came from:

- **Identity:** source, the source's own ID, canonical URL.
- **Content:** title per language (KA, EN, RU when present), category.
- **Time and place:** start and end as ISO 8601 with offset, raw venue name.
- **Tickets:** minimum and maximum price in GEL, availability, cancelled or scheduled.

Deduplication uses exact keys first (a tkt.ge show ID found on opera.ge or yolo.ge), then venue + start time + normalised title. Descriptions are not copied; the site links to the source page for details and tickets.

Open questions:

- [ ] Will tkt.ge and biletebi.ge provide a partner or affiliate feed? It would replace page parsing and could carry referral revenue.
- [ ] What request rate is acceptable to each ticketing site for a daily crawl?
- [ ] Render every tkt.ge show page on each run, or only new and changed ones? Each page takes a few seconds in Chromium.

## Content management

The system needs a CMS for the content that no crawler produces. The CMS is not chosen yet; Sanity is the leading candidate. Editors use it for:

- **Curated events:** tier 4 items from Facebook, Instagram and City Hall announcements, entered by hand. Telegram roundups arrive as drafts (see below).
- **Corrections:** overriding a crawled event's title, venue, time or category when the source is wrong.
- **Reference data:** the canonical venue list, the category vocabulary and the holiday calendar.

Open questions:

- [x] Crawled events live in Postgres. How do curated events and overrides from Sanity reach it: a webhook on each publish, or a sync during each crawl? Neither: they never go into Postgres. The build reads published Sanity events directly (`src/data/sanity-events.ts`), and one whose `sourceUrl` matches a crawled event's ticket link replaces that event.
- [ ] Is Sanity enough for the three uses above, and does it fit the Cloudflare Workers build (read token at build time)?

## Architecture

Events live in a cloud Postgres, and search runs on the server. Ingest is Python (Scrapy), run from a local machine; everything that serves the site, including the Search Worker, is TypeScript on Cloudflare Workers. The MVP has no accounts, saved events, reminders or emails, so there is no other backend. The Search Worker asks Gemini to turn the phrase into filters and expanded terms, then runs the query against the search index.

```mermaid
flowchart LR
    subgraph GH[Local machine, run by hand; GitHub Actions disabled]
        crawl[Scrapy spiders<br/>one per source, Python]
        merge[Merge and dedup<br/>transliterate, match venues]
    end
    subgraph CF[Cloudflare Workers, TypeScript]
        site[Site Worker<br/>static assets]
        search[Search Worker<br/>Gemini, then SQL;<br/>rules as fallback]
    end
    sources[Event sources<br/>ticketing sites, aggregators, news] --> crawl --> merge --> store[(Postgres<br/>full-text + trigram)]
    sanity[Sanity CMS<br/>curated events, overrides, venues] --> build[Astro build<br/>run by npm run deploy]
    store -- first page rendered at build time --> build
    build --> site --> browser[Browser]
    browser -- search phrase --> search
    search --> gemini[Gemini<br/>phrase to filters and expanded terms]
    search --> store
```

The spiders write merged events to Postgres. After each crawl, and after Sanity publishes, the site is rebuilt and deployed by hand (`npm run deploy`), so the first page of events shows without waiting for a search. The browser sends each search phrase to the Search Worker. Search uses Postgres full-text search; Algolia was considered and not chosen (see Search). The site reads fixtures from `src/data/events.ts` by default; a build with `EVENTS_SOURCE=postgres` reads the event store instead (see `src/data/feed.ts`).

## Home page

The home page is one static page with three columns on desktop (filters, list, preview) and one column on phones, where the filters open as a bottom sheet and a tapped event opens full screen. A bottom bar offers Events, Filters, Submit and Tip.

- **One state for search, filters and chips.** Typing a phrase is read into the filters (when, time of day, price, categories, districts, free-text words), so "jazz tomorrow in Vera" ticks Tomorrow, Music and Vera in the panel and shows them as chips above the list. Clicking an option or removing a chip changes the same state, and the list follows. The search itself is the same `searchEvents` on the page, so the typed and the clicked route give the same results. Each option shows how many events it would give with the other filters kept.
- **Default date.** With no date chosen the page shows today if anything is on today, otherwise every upcoming date. Removing the date chip shows all dates.
- **The list** is in date order, in sections by day part (morning and afternoon, evening from 18:00, late from 22:00), with the day named when the list spans several days; with free-text words it is in relevance order under "Best matches". It shows 20 events at a time with "Show more".
- **The URL** keeps the typed text in `?q=` and, once an option was clicked, the filters in `when`, `time`, `price`, `cat` and `district`, so a filtered view can be shared.
- **Without JavaScript** every event is still in the page as a row with a link to its own page; the script only shows, hides and reorders the rows and fills the preview from the embedded feed.
- **Editors' picks** (events marked `featured`, up to five) sit in a short strip above the list.

Colours switch between a light theme and a dark one that follows the system setting. Tap targets are at least 40 px on phones.

## Search

A search phrase becomes a query in two steps: Gemini reads the phrase, and the search index runs it.

1. The browser sends the phrase to the Search Worker.
2. The Worker asks Gemini for JSON in a fixed schema: when (as a token such as `tonight` or `this_weekend`), time of day, price limit, districts, categories, free-text terms, and expanded terms in two tiers: synonyms and translations ("jazz" → "ჯაზი", "джаз"), and related single words ("blues", "swing"), which match at half the weight so exact hits rank first.
3. The Worker resolves the `when` token against the current Tbilisi time itself, so the model never does date arithmetic. It drops any district or category outside our vocabularies.
4. The index applies the filters and ranks the remaining events by text match. If nothing matches, it drops filters one kind at a time (district, time of day, price, date, category; never the search words) until something does, and the list says which it dropped.
5. If Gemini fails or is too slow, the Worker uses today's rule-based parser (`src/lib/search.ts`) instead. The chips under the search box come from the structured query either way.

Repeated phrases are cached by their normalised text, so popular searches call Gemini once. Search phrases go to Google, so the privacy notice has to say so.

### Search index: Postgres or Algolia

| | Postgres full-text search | [Algolia Free plan](https://www.algolia.com/pricing/free-plan) |
| --- | --- | --- |
| Cost | No per-search fee; the Postgres host's plan | Free up to 10,000 searches a month and 50,000 records |
| Data | Searches the event store directly | A second copy of the events, synced after each crawl and each Sanity publish |
| Georgian | No built-in Georgian configuration: `simple` (no stemming) plus `pg_trgm` for typos and transliteration | Typo tolerance and prefix search out of the box |
| Search as you type | Fine; each keystroke is a database query | Each keystroke counts toward the 10,000 a month |
| Work to build | Ranking and typo handling written in SQL | Less: ranking, facets and highlighting are built in |

Decision: Postgres. The events must live there anyway, so it needs no sync, and it has no monthly search cap. 10,000 searches a month is about 330 a day, which a public site with search-as-you-type would pass quickly. Algolia becomes the better choice if search quality in Postgres falls short and the paid plan is affordable. Algolia moved from 1 million to 50,000 free records in August 2026, per [a pricing tracker](https://www.usagepricing.com/blueprint/activity/algolia-2026-08-12-free-plan-records-cut); both limits are far above our event count.

Open questions:

- [ ] If Postgres search quality falls short in testing, is Algolia's paid plan affordable?
- [ ] Which Gemini model, and how long does the Worker wait before falling back to the rule-based parser? Currently `gemini-3.5-flash-lite` and 2.5 s, both settable (`GEMINI_MODEL`, `GEMINI_TIMEOUT_MS`). On the free tier the eval passed 17 of 18 phrases at about 1 s each (one timed out); `gemini-flash-latest` has no free quota there.
- [ ] How is Gemini's output tested? Unit tests stub the model. `npm run eval:gemini` runs 17 phrases (English, Georgian, Russian, one prompt injection) with expected filters against the real model; it has not been run yet because no key was available.
- [ ] Gemini API paid or free tier? Google's terms differ on whether prompts may be used to improve its products.
- [ ] Does Gemini run on every keystroke, or only when the user submits, with the rule-based parser driving suggestions while typing?

## Search engines and answer engines

The site is public at `https://www.kartulidzeba.app` (`SITE_URL` overrides it for other builds). Everything below is generated at build time from the same feed as the page, so it stays in step with the listings.

| Route | What it is for |
| --- | --- |
| `/events/<id>/` | One page per event: a plain-language summary (what, where, when in Tbilisi time, price), booking and calendar links, and schema.org `Event` JSON-LD. Row titles link here. An event that is over keeps its page for 90 days, marked as ended, with similar upcoming events and no booking link; listings of one event on several sites (same start, venue and telling title words) are merged into one event, with one permanent address, its first-seen listing's, which the others name as canonical. |
| `/category/<slug>/`, `/district/<slug>/` | A landing page per category and per district that has at least one upcoming event: a one-line summary, the events soonest first, `BreadcrumbList` and `ItemList` JSON-LD. Linked from the home page's Browse list. |
| `/sitemap.xml` | The home page, `/submit`, the landing pages and every upcoming event's page (not ended ones). |
| `/robots.txt` | Allows crawlers, names the AI assistants' bots (GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot, Claude-SearchBot, Claude-User, PerplexityBot, Google-Extended), blocks `/calendar/`, and points to the sitemap. |
| `/llms.txt` | A short Markdown map of the site for AI assistants, with the 25 soonest events. |
| `/events.json` | The whole listing as JSON, with a `demo` flag. |
| `/pages.json` | The event ids and sessions in this build, for the deploy log. |
| `/404` | Error page, `noindex`. |

Every page also gets a canonical link, robots meta, Open Graph and Twitter tags. The home page adds `WebSite` JSON-LD with a `?q=` search action, a `CollectionPage` whose `dateModified` says when the listing was built, and an `ItemList` of the 50 soonest events. Its meta description states the real event count, date span and top categories, and a short visible paragraph at the foot of the list gives the same facts in plain sentences (counts, today, top categories and districts, how many are free) for answer engines to quote. The page has one `h1`, hidden visually, and each row's time carries its date as hidden text, because the day headings are built by script. Event pages mark free events with `isAccessibleForFree`. Event pictures appear in link previews only when they are crawled events with a picture URL.

Fixture events are invented, so a build without `EVENTS_SOURCE=postgres` marks every page `noindex`, makes `robots.txt` disallow everything and emits no structured data. Event pages are static, so a script on the page shows the ended notice when an event passes before the next rebuild.

## Deployment

The site and the backend functions run as one Cloudflare Worker (`kartulidzeba`), written in TypeScript, deployed with `npm run deploy` (a live-data build, then `wrangler deploy`, then a record of the published pages in the Postgres tables `site_deploys` and `site_pages`, for reading Search Console's figures against each event's date): the site is a static Astro build served as Worker static assets and rebuilt whenever events change, and a Search Worker answers searches. Ingest is the exception: Python Scrapy spiders, run by hand from a local machine. They were meant to run on GitHub Actions (`.github/workflows/crawl.yml`), whose runners come with a browser for tkt.ge, run Python without a Workers port and are free for this load, but biletebi.ge and tkt.ge refused GitHub's runners, so the workflow is disabled (2026-12-22; `gh workflow enable crawl` turns it back on). Events live in a cloud Postgres.

| Part | Runs on | Trigger | Secrets |
| --- | --- | --- | --- |
| Astro site | Cloudflare Workers (static assets) | Push to `main`; `npm run deploy` after a crawl or a Sanity publish | None at runtime |
| Search Worker | Cloudflare Workers | A search request from the browser | Postgres connection, Gemini API key; Algolia search key if chosen |
| Crawlers + merge | A local machine (Python, Scrapy, Playwright Chromium) | Run by hand since 2026-12-12: the spiders, then the news, Telegram and autopublish readers, then `npm run deploy`. The GitHub Actions workflow is disabled (2026-12-22), because GitHub's runners were refused by biletebi.ge and tkt.ge | `DATABASE_URL`, `SANITY_WRITE_TOKEN`, `GEMINI_API_KEY` |
| Telegram digest | A local machine (`scripts/telegram-digest.ts`) | Posted by hand after a deploy, from the live `events.json`: daily (today) and Thursdays (the weekend). The GitHub Actions workflow (`telegram.yml`) is disabled (2026-12-22), because its scheduled runs started hours late | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` (the channel, @kartulidzieba) |
| Event store | Cloud Postgres (provider to be chosen); the crawl connects directly, Workers through Cloudflare Hyperdrive | Written by the crawl; read by the build and the Search Worker | Connection string |
| Sanity Studio + Content Lake | Sanity hosting | Editors publish; the next deploy picks it up | Sanity read token for the build |

The build reads events with a plain `pg` connection at build time; the Search Worker, which will connect through Hyperdrive, is still to do. Local development uses the same schema: `docker-compose.yml` runs Postgres 17 on port 5433, and `db/init/001_schema.sql` creates the `events` table with a weighted full-text column (English and Russian stemming, `simple` for Georgian) and trigram indexes on titles.

Analytics: the browser batches its events (what a list showed, what was opened, booking and calendar clicks, searches) to the same Worker at `/api/events`, which writes them to Workers Analytics Engine for later model training. Analytics Engine keeps three months, so the data has to be exported before then. Cloudflare Web Analytics counts page views only, because it has no custom events.

Release flow:

1. A commit to `main` builds and deploys the site to production. There is no staging environment yet.
2. After a crawl, the site is redeployed by hand with `npm run deploy`, since it reads events at build time.
3. A Sanity publish reaches the site at the next deploy, for the same reason.
4. The build fetches events from the store and Sanity, and fails without deploying if either is unreachable, so the live site keeps its last good version.

Open questions:

- [x] Do the ticketing sites keep accepting requests from GitHub's runner IPs? No: biletebi.ge and tkt.ge refused them, so the crawl runs from a local machine and the workflow is disabled. A scheduled crawl needs another runner.
- [x] GitHub turns scheduled workflows off after 60 days without commits in a public repository. No longer applies: the crawl and digest workflows are disabled.
- [ ] Which Postgres provider? Hyperdrive works with any Postgres reachable over the internet.
- [ ] How often should the site rebuild? A static build goes stale between runs, so "tonight" listings depend on the last build.
- [ ] How many events does the build put on the first page, now that search runs on the server?
- [ ] Who gets alerted when a crawler breaks because a site changed its markup, and how?
- [ ] Do we need a staging environment, or are preview builds enough?

## Sources

Pages opened on 2026-12-08: [biletebi.ge](https://biletebi.ge/en) · [tkt.ge](https://tkt.ge/en) · [yolo.ge](https://yolo.ge/en) · [allevents.in](https://allevents.in/tbilisi) · [Songkick](https://www.songkick.com/metro-areas/28943-georgia-tbilisi) · [Yandex Afisha](https://afisha.yandex.ru/tbilisi) · [Meetup](https://www.meetup.com/find/?location=ge--Tbilisi) · [opera.ge](https://opera.ge) · [Bachtrack](https://bachtrack.com/city/tbilisi) · Found by web search on 2026-12-11, not opened: [tbilisievents.ge](https://tbilisievents.ge/) · [events-ge.com](https://events-ge.com/en/tbilisi/events) · [tiksit.com](https://www.tiksit.com/) · [Bandsintown](https://www.bandsintown.com/c/tbilisi-georgia) · [Oazis](https://oazis.app/en/whats-on/tbilissi/tonight) · [calendar.ge](https://calendar.ge/en/in/georgia/tbilisi) · [mertskhali.ge](https://mertskhali.ge/en/events/city/tbilisi) · [Keen](https://keen.events/en/tbilisi/) · [My Tbilisi](https://mytbilisi.ge/events) · [@tbilisi_expat_community](https://t.me/s/tbilisi_expat_community) · [@georgiaafisha](https://t.me/s/georgiaafisha) · [TGStat](https://tgstat.com/channel/@georgiaafisha) · [cbw.ge](https://cbw.ge/category/events) · [In Your Pocket](https://www.inyourpocket.com/tbilisi) · robots.txt of [tkt.ge](https://tkt.ge/robots.txt), [biletebi.ge](https://biletebi.ge/robots.txt), [yolo.ge](https://yolo.ge/robots.txt), [allevents.in](https://allevents.in/robots.txt), [ra.co](https://ra.co/robots.txt).

Songkick API terms: [JamBase comparison](https://data.jambase.com/compare/songkick). Songkick's own [developer page](https://www.songkick.com/developer) says the same.
