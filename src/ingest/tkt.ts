/**
 * tkt.ge adapter.
 *
 * Discovery: one sitemap per category and language lists that category's shows, such as
 * /en/concerts/sitemap.xml with entries like /en/show/33586/keto-and-kote. Georgian pages have no
 * language prefix; Russian ones use /ru/. Sitemaps are plain XML and need no browser.
 *
 * Event data: a show page arrives as an empty Next.js shell. The browser fetches the show from
 * tkt.ge's private API and only then writes schema.org JSON-LD into the page: one `Event` (or
 * `MusicEvent`, `TheaterEvent`, …) per session, each with an `@id` ending in `#event-<session id>`.
 * That session id is the same in every language. This adapter reads only that public JSON-LD,
 * from pages rendered by a headless browser (`Renderer`). It never calls the private API, as
 * docs/system-design.md says.
 *
 * Plain TypeScript with no Node-only APIs: it runs in a Cloudflare Worker, in Node and in tests.
 */

import {
  getText,
  isObj,
  isSchemaEvent,
  jsonLdItems,
  mergeLanguages,
  num,
  schemaStatus,
  sitemapLocs,
  sleep,
  str,
  toTbilisiTime,
  type Obj,
} from './common.ts';
import type { SourceEvent } from './types.ts';

export const SOURCE = 'tkt.ge';
const ORIGIN = 'https://tkt.ge';

/**
 * Category sitemaps crawled by default. Left out: `international` (shows abroad), `batumi`
 * (another city), `movies` (cinema sessions), `museum`, `railway`, `transport`, `tourism`, and
 * the organisers' own sitemaps.
 */
export const DEFAULT_CATEGORIES = [
  'concerts',
  'theatre',
  'opera',
  'festival',
  'kids',
  'standup',
  'sport',
  'masterclass',
  'hobby',
  'newyear',
  'conferences',
] as const;

export type Lang = 'en' | 'ka' | 'ru';

const PATH_PREFIX: Record<Lang, string> = { ka: '', en: 'en/', ru: 'ru/' };

export function categorySitemapUrl(category: string, lang: Lang): string {
  return `${ORIGIN}/${PATH_PREFIX[lang]}${category}/sitemap.xml`;
}

// ---------------------------------------------------------------------------------------------
// Sitemaps

export interface ShowRef {
  url: string;
  lang: Lang;
  showId: string;
  slug: string;
}

/** Splits a show URL into language, show id and slug; null for any other URL or language. */
export function showRef(url: string): ShowRef | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.hostname !== 'tkt.ge' && parsed.hostname !== 'www.tkt.ge') return null;
  const parts = parsed.pathname.split('/').filter(Boolean);
  let lang: Lang = 'ka';
  if (parts[0] && /^[a-z]{2}$/.test(parts[0])) {
    const prefix = parts.shift();
    if (prefix !== 'en' && prefix !== 'ru') return null;
    lang = prefix;
  }
  const [kind, showId, slug] = parts;
  if (kind !== 'show' || !showId || !/^\d+$/.test(showId)) return null;
  return { url: `${ORIGIN}${parsed.pathname}`, lang, showId, slug: slug ?? '' };
}

/** The show pages in a category sitemap. Venue and category pages are skipped. */
export function parseShowSitemap(xml: string): ShowRef[] {
  const refs: ShowRef[] = [];
  for (const loc of sitemapLocs(xml)) {
    const ref = showRef(loc);
    if (ref) refs.push(ref);
  }
  return refs;
}

// ---------------------------------------------------------------------------------------------
// Rendered show pages

function placeOf(location: unknown): Pick<SourceEvent, 'geo'> & { name?: string; address?: string } {
  if (!isObj(location)) return { name: str(location) };
  const address = location['address'];
  const street = isObj(address)
    ? [str(address['streetAddress']), str(address['addressLocality'])].filter(Boolean).join(', ') || undefined
    : str(address);
  const geo = isObj(location['geo']) ? location['geo'] : undefined;
  const lat = num(geo?.['latitude']);
  const lng = num(geo?.['longitude']);
  return {
    name: str(location['name']),
    address: street,
    geo: lat !== undefined && lng !== undefined ? { lat, lng } : undefined,
  };
}

function pricesOf(offers: Obj[]): number[] {
  return offers
    .flatMap((o) => [num(o['price']), num(o['lowPrice']), num(o['highPrice'])])
    .filter((p): p is number => p !== undefined);
}

/**
 * Parses a rendered show page into one record per session, in the page's own language.
 * `category` is the sitemap the page came from; the page itself does not name one. A page
 * rendered before its scripts finished has no JSON-LD and gives an empty list.
 */
export function parseShowPage(html: string, url: string, category?: string): SourceEvent[] {
  const ref = showRef(url);
  if (!ref) return [];
  const records = new Map<string, SourceEvent>();
  for (const item of jsonLdItems(html).filter(isSchemaEvent)) {
    const start = toTbilisiTime(item['startDate']);
    const title = str(item['name']);
    if (!start || !title) continue;
    const session = /#event-(\d+)$/.exec(str(item['@id']) ?? '')?.[1] ?? start;
    const sourceId = `show/${ref.showId}#${session}`;
    if (records.has(sourceId)) continue;

    const offers = (Array.isArray(item['offers']) ? item['offers'] : [item['offers']]).filter(isObj);
    const prices = pricesOf(offers);
    const place = placeOf(item['location']);
    const image = Array.isArray(item['image']) ? item['image'][0] : item['image'];
    const end = toTbilisiTime(item['endDate']);

    const record: SourceEvent = {
      source: SOURCE,
      sourceId,
      url: ref.url,
      title: { [ref.lang]: title },
      start,
      venue: place.name ? { [ref.lang]: place.name } : {},
      soldOut: offers.length > 0 && offers.every((o) => String(o['availability'] ?? '').endsWith('SoldOut')),
      status: schemaStatus(item['eventStatus']),
    };
    if (category) record.sourceCategory = category;
    if (end && end > start) record.end = end;
    if (place.address) record.venueAddress = { [ref.lang]: place.address };
    if (place.geo) record.geo = place.geo;
    if (prices.length) {
      record.priceMinGel = Math.min(...prices);
      record.priceMaxGel = Math.max(...prices);
    }
    if (str(image)) record.imageUrl = str(image);
    records.set(sourceId, record);
  }
  return [...records.values()].sort((a, b) => a.start.localeCompare(b.start));
}

// ---------------------------------------------------------------------------------------------
// Rendering

/** Returns a page's HTML after its scripts have run. */
export type Renderer = (url: string) => Promise<string>;

export interface BrowserRunOptions {
  accountId: string;
  /** An API token with the "Browser Run - Edit" permission. */
  apiToken: string;
  fetch?: typeof fetch;
  /** Page load timeout in milliseconds; Browser Run allows up to 60000. */
  timeoutMs?: number;
}

/**
 * A renderer backed by the Cloudflare Browser Run (formerly Browser Rendering) /content REST
 * endpoint. It waits for the network to go quiet, so the show data has arrived, and skips
 * images, styles and fonts, which the JSON-LD does not need.
 */
export function browserRunRenderer(options: BrowserRunOptions): Renderer {
  const fetchFn = options.fetch ?? fetch;
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${options.accountId}/browser-run/content`;
  return async (url) => {
    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: { authorization: `Bearer ${options.apiToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        url,
        gotoOptions: { waitUntil: 'networkidle0', timeout: options.timeoutMs ?? 30_000 },
        rejectResourceTypes: ['image', 'stylesheet', 'font', 'media'],
      }),
    });
    if (!res.ok) throw new Error(`Browser Run HTTP ${res.status} for ${url}`);
    const body: unknown = await res.json();
    // The Cloudflare API envelope: { success, errors, result }.
    if (isObj(body) && body['success'] === true && typeof body['result'] === 'string') return body['result'];
    throw new Error(`Browser Run returned no HTML for ${url}`);
  };
}

// ---------------------------------------------------------------------------------------------
// Network

export interface CrawlOptions {
  /** Renders show pages; see `browserRunRenderer`. */
  render: Renderer;
  /** Fetches sitemaps. Defaults to the global fetch. */
  fetch?: typeof fetch;
  categories?: readonly string[];
  /** Page languages to render, in order; the first one's URL is kept. English and Georgian by default. */
  languages?: readonly Lang[];
  /** Pause between requests, in milliseconds. */
  delayMs?: number;
  /** Stop after rendering this many pages; for trial runs. */
  maxPages?: number;
  /** Called for each sitemap or page that fails, instead of aborting the crawl. */
  onError?: (url: string, error: unknown) => void;
  /** The clock, to drop sessions that have already started. */
  now?: Date;
}

/** Crawls the chosen categories and returns upcoming sessions, merged across languages. */
export async function crawlTkt(options: CrawlOptions): Promise<SourceEvent[]> {
  const fetchFn = options.fetch ?? fetch;
  const categories = options.categories ?? DEFAULT_CATEGORIES;
  const languages = options.languages ?? ['en', 'ka'];
  const delayMs = options.delayMs ?? 1000;
  const onError = options.onError ?? (() => {});
  const nowIso = toTbilisiTime((options.now ?? new Date()).toISOString())!;

  // A show can sit in several sitemaps (a concert is also under `newyear`); render it once per
  // language and keep the first category it was found under.
  const categoryOf = new Map<string, string>();
  const pages = new Map<string, ShowRef>();
  for (const lang of languages) {
    for (const category of categories) {
      const url = categorySitemapUrl(category, lang);
      try {
        for (const ref of parseShowSitemap(await getText(fetchFn, url))) {
          if (ref.lang !== lang) continue;
          if (!categoryOf.has(ref.showId)) categoryOf.set(ref.showId, category);
          const key = `${ref.lang}:${ref.showId}`;
          if (!pages.has(key)) pages.set(key, ref);
        }
      } catch (error) {
        onError(url, error);
      }
      await sleep(delayMs);
    }
  }

  // Show by show, each show's languages together, so a trial run with `maxPages` still merges.
  const queue: ShowRef[] = [];
  for (const showId of categoryOf.keys()) {
    for (const lang of languages) {
      const ref = pages.get(`${lang}:${showId}`);
      if (ref) queue.push(ref);
    }
  }

  const records: SourceEvent[] = [];
  const limit = options.maxPages ?? Infinity;
  for (const ref of queue.slice(0, limit)) {
    try {
      records.push(...parseShowPage(await options.render(ref.url), ref.url, categoryOf.get(ref.showId)));
    } catch (error) {
      onError(ref.url, error);
    }
    await sleep(delayMs);
  }
  return mergeLanguages(records).filter((r) => r.start >= nowIso);
}
