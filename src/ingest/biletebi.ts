/**
 * biletebi.ge adapter.
 *
 * Discovery: the sitemap index at /sitemaps/sitemaps.xml links one sitemap per category
 * (concerts.xml, theatres.xml, …), each listing every event page in Georgian (/concerts/<slug>)
 * and English (/en/concerts/<slug>).
 *
 * Event data: the site is a Next.js app, and each event page streams its data to the browser as
 * React Server Components payload in `self.__next_f.push([1, "…"])` scripts. Two copies of the
 * event sit in that payload:
 *   - `eventData`, the app's own props: every session with its start, price range and sold-out
 *     flag. This is the primary source.
 *   - a schema.org `Event` (JSON-LD) for search engines. It is missing on some pages and keeps
 *     only the first session's start, so it is the fallback.
 * Times on the site are UTC and are converted to Tbilisi time (UTC+4) here.
 *
 * Only the network layer (`crawlBiletebi`) does I/O, through an injectable `fetch`, so the same
 * code runs in a Cloudflare Worker, in Node and in tests. It uses no Node-only APIs.
 */

import type { EventStatus, LocalizedText, SourceEvent } from './types.ts';

export const SOURCE = 'biletebi.ge';
const ORIGIN = 'https://biletebi.ge';
export const SITEMAP_INDEX_URL = `${ORIGIN}/sitemaps/sitemaps.xml`;

/** Category sitemaps crawled by default. Transport, railway, cinema, fitness and the like are left out. */
export const DEFAULT_CATEGORY_SITEMAPS = ['concerts', 'theatres', 'circus', 'sport', 'sabavshvo'] as const;

export type Lang = 'en' | 'ka';

// ---------------------------------------------------------------------------------------------
// Sitemaps

export interface EventPageRef {
  url: string;
  lang: Lang;
  category: string;
  slug: string;
}

const XML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function xmlText(s: string): string {
  return s.trim().replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => XML_ENTITIES[name] ?? '');
}

function locs(xml: string): string[] {
  return [...xml.matchAll(/<loc>([\s\S]*?)<\/loc>/g)].map((m) => xmlText(m[1] ?? ''));
}

/** The child sitemap URLs listed in a sitemap index. */
export function parseSitemapIndex(xml: string): string[] {
  return locs(xml);
}

/** The event pages in a category sitemap. Category index pages such as /en/concerts are skipped. */
export function parseEventSitemap(xml: string): EventPageRef[] {
  const refs: EventPageRef[] = [];
  for (const loc of locs(xml)) {
    const ref = eventPageRef(loc);
    if (ref) refs.push(ref);
  }
  return refs;
}

/** Splits an event page URL into language, category and slug; null for any other URL. */
export function eventPageRef(url: string): EventPageRef | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.hostname !== 'biletebi.ge') return null;
  const parts = parsed.pathname.split('/').filter(Boolean);
  const lang: Lang = parts[0] === 'en' ? 'en' : 'ka';
  if (lang === 'en') parts.shift();
  if (parts.length !== 2) return null;
  const [category, slug] = parts as [string, string];
  return { url: parsed.href, lang, category, slug };
}

// ---------------------------------------------------------------------------------------------
// React Server Components payload

/** Joins the string chunks that the page pushes into `self.__next_f`. */
export function decodeFlight(html: string): string {
  let out = '';
  for (const m of html.matchAll(/self\.__next_f\.push\((\[[\s\S]*?\])\)<\/script>/g)) {
    let chunk: unknown;
    try {
      chunk = JSON.parse(m[1] ?? '');
    } catch {
      continue;
    }
    if (Array.isArray(chunk) && chunk[0] === 1 && typeof chunk[1] === 'string') out += chunk[1];
  }
  return out;
}

/**
 * Splits the payload into rows by id. A row is either `<id>:<json>\n`, or a text row
 * `<id>:T<hex byte length>,<text>` with no terminator, whose length counts UTF-8 bytes. That is
 * why this works on bytes: Georgian letters take three bytes each.
 */
export function flightRows(flight: string): Map<string, string> {
  const bytes = new TextEncoder().encode(flight);
  const decoder = new TextDecoder();
  const rows = new Map<string, string>();
  const COLON = 0x3a;
  const NEWLINE = 0x0a;
  const COMMA = 0x2c;
  let pos = 0;
  while (pos < bytes.length) {
    const colon = bytes.indexOf(COLON, pos);
    if (colon < 0) break;
    const id = decoder.decode(bytes.subarray(pos, colon));
    if (!/^[0-9a-f]+$/.test(id)) {
      // Not at a row start (a stray newline, say): skip to the next line.
      const next = bytes.indexOf(NEWLINE, pos);
      if (next < 0) break;
      pos = next + 1;
      continue;
    }
    const comma = bytes.indexOf(COMMA, colon);
    const header = comma > 0 ? decoder.decode(bytes.subarray(colon + 1, comma)) : '';
    const text = /^T[0-9a-f]+$/.exec(header);
    if (text) {
      const start = comma + 1;
      const end = start + parseInt(header.slice(1), 16);
      rows.set(id, decoder.decode(bytes.subarray(start, end)));
      pos = end;
    } else {
      let end = bytes.indexOf(NEWLINE, colon);
      if (end < 0) end = bytes.length;
      rows.set(id, decoder.decode(bytes.subarray(colon + 1, end)));
      pos = end + 1;
    }
  }
  return rows;
}

/** The JSON object that follows `key` in `text`, found by matching braces outside strings. */
export function objectAfter(text: string, key: string): unknown {
  const at = text.indexOf(key);
  if (at < 0) return undefined;
  const open = text.indexOf('{', at + key.length);
  if (open < 0) return undefined;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
    } else if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(open, i + 1));
        } catch {
          return undefined;
        }
      }
    }
  }
  return undefined;
}

/**
 * Resolves RSC string encodings: `$49` points to text row 49, `$$…` is a literal string that
 * starts with `$`, and `$undefined` is undefined. Other `$` references are left as they are.
 */
function resolveRefs(value: unknown, rows: Map<string, string>): unknown {
  if (typeof value === 'string') {
    if (value.startsWith('$$')) return value.slice(1);
    if (value === '$undefined') return undefined;
    const ref = /^\$([0-9a-f]+)$/.exec(value);
    if (ref) return rows.get(ref[1] ?? '') ?? value;
    return value;
  }
  if (Array.isArray(value)) return value.map((v) => resolveRefs(v, rows));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = resolveRefs(v, rows);
    return out;
  }
  return value;
}

// ---------------------------------------------------------------------------------------------
// Reading the two copies of the event

interface Session {
  start: string;
  priceMin?: number;
  priceMax?: number;
  soldOut: boolean;
}

/** What one page says about its event, in that page's language. */
interface PageEvent {
  title: string;
  venue?: string;
  category?: string;
  imageUrl?: string;
  end?: string;
  status: EventStatus;
  sessions: Session[];
}

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

function num(v: unknown): number | undefined {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
}

/** `2026-12-08T18:00:00Z` → `2026-12-08T22:00:00+04:00`; undefined if it is not a date. */
export function toTbilisiTime(value: unknown): string | undefined {
  const s = str(value);
  if (!s) return undefined;
  const ms = Date.parse(s);
  if (Number.isNaN(ms)) return undefined;
  return new Date(ms + 4 * 3_600_000).toISOString().slice(0, 19) + '+04:00';
}

const STATUS: Record<string, EventStatus> = {
  EventScheduled: 'scheduled',
  EventCancelled: 'cancelled',
  EventPostponed: 'postponed',
  EventRescheduled: 'rescheduled',
  EventMovedOnline: 'scheduled',
};

function statusOf(ld: Obj | undefined): EventStatus {
  const raw = str(ld?.['eventStatus']);
  return (raw && STATUS[raw.replace(/^https?:\/\/schema\.org\//, '')]) || 'scheduled';
}

/** The schema.org Event: from the RSC payload, or from a plain script tag if the site switches. */
export function findJsonLdEvent(html: string, rows: Map<string, string>, flight: string): Obj | undefined {
  const candidates: string[] = [];
  const inline = /"id":"event-jsonld"[^{]*"dangerouslySetInnerHTML":\{"__html":("(?:[^"\\]|\\.)*")/.exec(flight);
  if (inline?.[1]) {
    try {
      const html = resolveRefs(JSON.parse(inline[1]), rows);
      if (typeof html === 'string') candidates.push(html);
    } catch {
      // Fall through to the other places.
    }
  }
  for (const m of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    candidates.push(m[1] ?? '');
  }
  for (const text of rows.values()) {
    if (text.includes('"@type":"Event"')) candidates.push(text);
  }
  for (const text of candidates) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      continue;
    }
    const items = Array.isArray(parsed) ? parsed : [parsed];
    const event = items.find((x): x is Obj => isObj(x) && x['@type'] === 'Event');
    if (event) return event;
  }
  return undefined;
}

function fromEventData(data: Obj, ld: Obj | undefined): PageEvent | undefined {
  const title = str(data['title']);
  const rawSessions = Array.isArray(data['events']) ? data['events'].filter(isObj) : [];
  if (!title || rawSessions.length === 0) return undefined;

  // A session is one entry per ticket type, so two entries can share a start (standing and
  // seated, say). Group them by start.
  const byStart = new Map<string, Session>();
  for (const s of rawSessions) {
    const start = toTbilisiTime(s['startsAt']);
    if (!start) continue;
    const min = num(s['minPrice']);
    const max = num(s['maxPrice']) ?? min;
    const soldOut = s['isSoldOut'] === true;
    const seen = byStart.get(start);
    if (!seen) {
      byStart.set(start, { start, priceMin: min, priceMax: max, soldOut });
    } else {
      if (min !== undefined) seen.priceMin = seen.priceMin === undefined ? min : Math.min(seen.priceMin, min);
      if (max !== undefined) seen.priceMax = seen.priceMax === undefined ? max : Math.max(seen.priceMax, max);
      seen.soldOut = seen.soldOut && soldOut;
    }
  }
  const sessions = [...byStart.values()].sort((a, b) => a.start.localeCompare(b.start));
  if (sessions.length === 0) return undefined;

  const end = toTbilisiTime(data['endsAt']);
  return {
    title,
    venue: str(data['locationTitle']),
    category: str(data['mainCategorySlug']),
    imageUrl: str(data['coverUrl']),
    // Only a single-session event's end belongs to that session.
    end: sessions.length === 1 && end && end > sessions[0]!.start ? end : undefined,
    status: statusOf(ld),
    sessions,
  };
}

function fromJsonLd(ld: Obj): PageEvent | undefined {
  const title = str(ld['name']);
  const start = toTbilisiTime(ld['startDate']);
  if (!title || !start) return undefined;
  const offers = (Array.isArray(ld['offers']) ? ld['offers'] : [ld['offers']]).filter(isObj);
  const prices = offers.map((o) => num(o['price'])).filter((p): p is number => p !== undefined);
  const soldOut = offers.length > 0 && offers.every((o) => String(o['availability'] ?? '').endsWith('SoldOut'));
  const location = ld['location'];
  const image = Array.isArray(ld['image']) ? ld['image'][0] : ld['image'];
  const end = toTbilisiTime(ld['endDate']);
  return {
    title,
    venue: isObj(location) ? str(location['name']) : str(location),
    imageUrl: str(image),
    end: end && end > start ? end : undefined,
    status: statusOf(ld),
    sessions: [
      {
        start,
        priceMin: prices.length ? Math.min(...prices) : undefined,
        priceMax: prices.length ? Math.max(...prices) : undefined,
        soldOut,
      },
    ],
  };
}

/**
 * Parses one event page into one record per session, in the page's own language. An event
 * that the page does not describe gives an empty list. Pass the Georgian and English pages of
 * the same event through `mergeLanguages` to get one record with both titles.
 */
export function parseEventPage(html: string, url: string): SourceEvent[] {
  const ref = eventPageRef(url);
  if (!ref) return [];
  const flight = decodeFlight(html);
  const rows = flightRows(flight);
  const ld = findJsonLdEvent(html, rows, flight);
  const data = resolveRefs(objectAfter(flight, '"eventData":'), rows);
  const page = (isObj(data) ? fromEventData(data, ld) : undefined) ?? (ld ? fromJsonLd(ld) : undefined);
  if (!page) return [];

  const canonical = `${ORIGIN}/en/${ref.category}/${ref.slug}`;
  return page.sessions.map((s) => {
    const event: SourceEvent = {
      source: SOURCE,
      // The slug is the same in both languages, so the two pages' records share this id.
      sourceId: `${ref.category}/${ref.slug}@${s.start}`,
      url: canonical,
      title: { [ref.lang]: page.title },
      sourceCategory: page.category ?? ref.category,
      start: s.start,
      venue: page.venue ? { [ref.lang]: page.venue } : {},
      soldOut: s.soldOut,
      status: page.status,
    };
    if (page.end) event.end = page.end;
    if (s.priceMin !== undefined) event.priceMinGel = s.priceMin;
    if (s.priceMax !== undefined) event.priceMaxGel = s.priceMax;
    if (page.imageUrl) event.imageUrl = page.imageUrl;
    return event;
  });
}

function mergeText(a: LocalizedText, b: LocalizedText): LocalizedText {
  return { ...b, ...a };
}

/** Joins records of the same session from different language pages; the first one seen wins on conflicts. */
export function mergeLanguages(records: SourceEvent[]): SourceEvent[] {
  const byId = new Map<string, SourceEvent>();
  for (const r of records) {
    const seen = byId.get(r.sourceId);
    if (!seen) {
      byId.set(r.sourceId, { ...r, title: { ...r.title }, venue: { ...r.venue } });
      continue;
    }
    seen.title = mergeText(seen.title, r.title);
    seen.venue = mergeText(seen.venue, r.venue);
    seen.end ??= r.end;
    seen.priceMinGel ??= r.priceMinGel;
    seen.priceMaxGel ??= r.priceMaxGel;
    seen.imageUrl ??= r.imageUrl;
  }
  return [...byId.values()];
}

// ---------------------------------------------------------------------------------------------
// Network

export interface CrawlOptions {
  /** Defaults to the global fetch. */
  fetch?: typeof fetch;
  /** Category sitemap names, such as `concerts` for /sitemaps/concerts.xml. */
  categories?: readonly string[];
  /** Page languages to fetch. Both by default, to get Georgian and English titles. */
  languages?: readonly Lang[];
  /** Pause between requests, in milliseconds. */
  delayMs?: number;
  /** Stop after this many event pages; for trial runs. */
  maxPages?: number;
  /** Called for each page that fails, instead of aborting the crawl. */
  onError?: (url: string, error: unknown) => void;
  /** The clock, to drop sessions that have already started. */
  now?: Date;
}

const USER_AGENT = 'kartuli-dzeba-crawler/0.1';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function getText(fetchFn: typeof fetch, url: string): Promise<string> {
  const res = await fetchFn(url, { headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xml' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

/** Crawls the chosen category sitemaps and returns upcoming sessions, merged across languages. */
export async function crawlBiletebi(options: CrawlOptions = {}): Promise<SourceEvent[]> {
  const fetchFn = options.fetch ?? fetch;
  const categories = new Set(options.categories ?? DEFAULT_CATEGORY_SITEMAPS);
  const languages = new Set(options.languages ?? ['en', 'ka']);
  const delayMs = options.delayMs ?? 1000;
  const onError = options.onError ?? (() => {});
  const nowIso = toTbilisiTime((options.now ?? new Date()).toISOString())!;

  const sitemapUrls = parseSitemapIndex(await getText(fetchFn, SITEMAP_INDEX_URL)).filter((u) => {
    const name = /\/sitemaps\/([^/]+)\.xml$/.exec(u)?.[1];
    return name !== undefined && categories.has(name);
  });

  const pages: EventPageRef[] = [];
  for (const url of sitemapUrls) {
    try {
      pages.push(...parseEventSitemap(await getText(fetchFn, url)).filter((p) => languages.has(p.lang)));
    } catch (error) {
      onError(url, error);
    }
    await sleep(delayMs);
  }

  const records: SourceEvent[] = [];
  const limit = options.maxPages ?? Infinity;
  for (const page of pages.slice(0, limit)) {
    try {
      records.push(...parseEventPage(await getText(fetchFn, page.url), page.url));
    } catch (error) {
      onError(page.url, error);
    }
    await sleep(delayMs);
  }
  return mergeLanguages(records).filter((r) => r.start >= nowIso);
}
