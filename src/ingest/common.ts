/** Helpers shared by the source adapters. Plain TypeScript with no Node-only APIs, so it runs in Workers. */

import type { EventStatus, LocalizedText, SourceEvent } from './types.ts';

export type Obj = Record<string, unknown>;

export const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** A finite number, from a number or a numeric string (schema.org prices are often strings). */
export function num(v: unknown): number | undefined {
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

/** A schema.org `eventStatus` URL or name; anything unknown or missing counts as scheduled. */
export function schemaStatus(value: unknown): EventStatus {
  const raw = str(value);
  return (raw && STATUS[raw.replace(/^https?:\/\/schema\.org\//, '')]) || 'scheduled';
}

/** Every `<script type="application/ld+json">` item on a page, with `@graph` and arrays flattened. */
export function jsonLdItems(html: string): Obj[] {
  const items: Obj[] = [];
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(m[1] ?? '');
    } catch {
      continue;
    }
    const queue = Array.isArray(parsed) ? [...parsed] : [parsed];
    while (queue.length) {
      const item = queue.shift();
      if (!isObj(item)) continue;
      if (Array.isArray(item['@graph'])) queue.push(...item['@graph']);
      else items.push(item);
    }
  }
  return items;
}

/** True for schema.org `Event` and its subtypes (`MusicEvent`, `TheaterEvent`, …). */
export function isSchemaEvent(item: Obj): boolean {
  const type = item['@type'];
  const types = Array.isArray(type) ? type : [type];
  return types.some((t) => typeof t === 'string' && t.endsWith('Event'));
}

function mergeText(first: LocalizedText, next: LocalizedText): LocalizedText {
  return { ...next, ...first };
}

/** Joins records of the same session from different language pages; the first one seen wins on conflicts. */
export function mergeLanguages(records: SourceEvent[]): SourceEvent[] {
  const byId = new Map<string, SourceEvent>();
  for (const r of records) {
    const seen = byId.get(r.sourceId);
    if (!seen) {
      const copy: SourceEvent = { ...r, title: { ...r.title }, venue: { ...r.venue } };
      if (r.venueAddress) copy.venueAddress = { ...r.venueAddress };
      byId.set(r.sourceId, copy);
      continue;
    }
    seen.title = mergeText(seen.title, r.title);
    seen.venue = mergeText(seen.venue, r.venue);
    if (r.venueAddress) seen.venueAddress = mergeText(seen.venueAddress ?? {}, r.venueAddress);
    seen.end ??= r.end;
    seen.priceMinGel ??= r.priceMinGel;
    seen.priceMaxGel ??= r.priceMaxGel;
    seen.imageUrl ??= r.imageUrl;
    seen.geo ??= r.geo;
    seen.sourceCategory ??= r.sourceCategory;
  }
  return [...byId.values()];
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export const USER_AGENT = 'kartuli-dzeba-crawler/0.1';

export async function getText(fetchFn: typeof fetch, url: string): Promise<string> {
  const res = await fetchFn(url, { headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xml' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

const XML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** The `<loc>` URLs of a sitemap or sitemap index, entities decoded. */
export function sitemapLocs(xml: string): string[] {
  return [...xml.matchAll(/<loc>([\s\S]*?)<\/loc>/g)].map((m) =>
    (m[1] ?? '').trim().replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => XML_ENTITIES[name] ?? ''),
  );
}
