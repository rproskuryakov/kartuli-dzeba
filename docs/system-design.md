# kartuli-dzeba — System Design

## Event sources

The two national ticketing platforms, [biletebi.ge](https://biletebi.ge/en) and [tkt.ge](https://tkt.ge/en), are the backbone. They sell tickets for most paid concerts, theatre, opera and sport in Tbilisi. Aggregators, venue sites and community platforms fill the gaps: niche music, meetups and free events. Pages were opened on 2026-12-08. Rows marked unverified were not checked, and Resident Advisor blocked the request.

| Source | Type | Coverage | Languages | Access notes |
| --- | --- | --- | --- | --- |
| [biletebi.ge](https://biletebi.ge/en) | Ticketing platform | Concerts, theatre, cinema, circus, sport, museums, kids, transport | KA, EN | robots.txt allows event pages; sitemap at /sitemaps/sitemaps.xml; iOS and Android apps |
| [tkt.ge](https://tkt.ge/en) | Ticketing platform | Concerts, theatre, opera, sport, festivals, kids, cinema, conferences, museums, transport | KA, EN | robots.txt allows event pages; sitemap at /sitemap.xml; event list renders client-side, so it may need a headless browser or its internal JSON |
| [yolo.ge](https://yolo.ge/en) | Curated listings + gift store | Weekly top 10 across concerts, nightlife, theatre, festivals, sport | EN, KA, RU | Links out to tkt.ge and biletebi.ge for tickets; sitemap at /sitemap.xml |
| [allevents.in/tbilisi](https://allevents.in/tbilisi) | Aggregator | Page claims about 210 events across music, parties, business, festivals, tech, kids | Mostly KA, some EN | Numeric event IDs; robots.txt sets a 10 s crawl delay for ClaudeBot |
| [Songkick](https://www.songkick.com/metro-areas/28943-georgia-tbilisi) | Concert aggregator | International touring acts; 4 upcoming listed | EN and others | API needs a paid partnership and licence fee, per [JamBase](https://data.jambase.com/compare/songkick); not open to hobbyist use |
| [Yandex Afisha](https://afisha.yandex.ru/tbilisi) | Aggregator | Large concerts | RU | Useful for the Russian-speaking audience |
| [Meetup](https://www.meetup.com/find/?location=ge--Tbilisi) | Community platform | Expat socials, language clubs, brunches | EN | Free events missing from ticketing sites; some listings are online or elsewhere |
| [Tbilisi Opera and Ballet Theatre](https://opera.ge) | Venue site | Opera, ballet, orchestra, choir | KA, EN | Full season playbill; tickets via tkt.ge |
| [Bachtrack](https://bachtrack.com/city/tbilisi) | Classical aggregator | Classical, opera, dance | EN and others | No upcoming Tbilisi events seen on 2026-12-08 |
| [Resident Advisor](https://ra.co/events/ge/tbilisi) | Club listings | Techno and club nights (Bassiani, KHIDI) | EN | Returned HTTP 403; robots.txt blocks ClaudeBot, GPTBot and CCBot by name |
| Tbilisi City Hall (tbilisi.gov.ge) | Municipal | City festivals: Tbilisoba, New Year programme, public concerts | KA, EN | Unverified; [Georgia Today](https://georgiatoday.ge/tbilisoba-2026-to-bring-two-days-of-concerts-food-and-cultural-events-across-tbilisi/) reports the Tbilisoba programme is published there |
| Telegram, Facebook, Instagram | Social channels | Underground parties, pop-ups, expat events | KA, RU, EN | Unverified; no stable channel list found, and channels come and go |

Two candidates were checked and dropped: [cbw.ge](https://cbw.ge/category/events) publishes business news rather than a calendar, and [In Your Pocket](https://www.inyourpocket.com/tbilisi) is a city guide with no event listings.

## Ingestion notes

Start with biletebi.ge and tkt.ge. Both publish sitemaps that robots.txt allows, and together they cover most paid events. The sitemaps returned HTTP 200 to a plain client on 2026-12-08, but an outside checker got 403, so test from the pipeline's own IP before relying on them. Add the other sources in tiers once the pipeline handles merging events that appear on more than one site.

| Tier | Sources | Method | Main risk |
| --- | --- | --- | --- |
| 1 | biletebi.ge, tkt.ge | Sitemap crawl + event page parse, daily | Markup changes; tkt.ge needs JS rendering |
| 2 | allevents.in, Meetup, opera.ge, Songkick | Page parse | Crawl delay; mixed-language titles |
| 3 | Yandex Afisha, yolo.ge, Bachtrack | Page parse, weekly | Mostly overlaps tiers 1–2 |
| 4 | Telegram, Facebook, Instagram, City Hall | Manual curation or user submissions | No stable channel list; platform terms restrict scraping |
| Excluded | Resident Advisor | None | Blocks AI crawlers by name in robots.txt |

- **Duplicates are common.** On 2026-12-08 the TAEMIN concert (9 Dec, Tbilisi Sports Palace) appeared on biletebi.ge, yolo.ge and Yandex Afisha. Merge on venue + start time + normalised title.
- **Titles come in three scripts.** Georgian, Latin and Cyrillic versions of the same event need transliteration before matching.
- **Venues need a canonical list.** "Sports Palace" and "Sport Palace" are the same venue on different sites.

Open questions:

- [ ] Do the terms of service of tkt.ge and biletebi.ge permit automated collection, or is a partnership or affiliate feed needed?
- [ ] Which Telegram channels and Facebook groups are active enough to curate?
- [ ] Does Tbilisi City Hall publish its events in a machine-readable form?

## Sources

Pages opened on 2026-12-08: [biletebi.ge](https://biletebi.ge/en) · [tkt.ge](https://tkt.ge/en) · [yolo.ge](https://yolo.ge/en) · [allevents.in](https://allevents.in/tbilisi) · [Songkick](https://www.songkick.com/metro-areas/28943-georgia-tbilisi) · [Yandex Afisha](https://afisha.yandex.ru/tbilisi) · [Meetup](https://www.meetup.com/find/?location=ge--Tbilisi) · [opera.ge](https://opera.ge) · [Bachtrack](https://bachtrack.com/city/tbilisi) · [cbw.ge](https://cbw.ge/category/events) · [In Your Pocket](https://www.inyourpocket.com/tbilisi) · robots.txt of [tkt.ge](https://tkt.ge/robots.txt), [biletebi.ge](https://biletebi.ge/robots.txt), [yolo.ge](https://yolo.ge/robots.txt), [allevents.in](https://allevents.in/robots.txt), [ra.co](https://ra.co/robots.txt).

Songkick API terms: [JamBase comparison](https://data.jambase.com/compare/songkick). Songkick's own [developer page](https://www.songkick.com/developer) refused automated requests (HTTP 406).
