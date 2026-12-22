/** Structured data and plain-text summaries for search engines and AI answer engines. Pure functions. */
import { SITE_NAME } from '../config.ts';
import { BOOKING_LABELS, CATEGORIES, type TbilisiEvent } from '../data/events.ts';
import { dayKey } from './days.ts';

const tz = 'Asia/Tbilisi';
const when = new Intl.DateTimeFormat('en-GB', {
  timeZone: tz,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export const eventPath = (e: Pick<TbilisiEvent, 'id'>) => `/events/${e.id}/`;

/** The drawn title card of an event that has no picture of its own (`pages/events/[id].png.ts`). */
export const cardPath = (e: Pick<TbilisiEvent, 'id'>) => `/events/${e.id}.png`;

/** Organizers whose own website we know. Sources give only names, so others have no `url`. */
const ORGANIZER_URLS: Record<string, string> = {
  'Cavea Cinemas': 'https://cavea.ge/',
  'FOMO Cinema': 'https://fomocinema.ge/',
};

export const absoluteUrl = (site: string | URL, path: string) => new URL(path, site).href;

/** One or two plain sentences that stand alone: what, where, when, how much. Used as the meta description. */
export function eventSummary(e: TbilisiEvent): string {
  const place = [e.venue, e.district].filter(Boolean).join(', ');
  const kinds = e.categories.map((c) => CATEGORIES[c].label.toLowerCase());
  let text = `${e.title}${kinds.length ? ` (${kinds.join(', ')})` : ''} at ${place}, Tbilisi, on ${when.format(new Date(e.start))} (Tbilisi time).`;
  if (e.soldOut) text += ' Sold out.';
  else if (e.priceGel === 0) text += ' Free entry.';
  else if (e.priceGel != null) text += ` Tickets from ₾${e.priceGel}.`;
  if (e.description) text += ` ${e.description}`;
  return text;
}

/** schema.org Event, for Google's event rich results and for answer engines. One that is `over` has no offer and no drawn card. */
export function eventJsonLd(e: TbilisiEvent, site: string | URL, over = false): Record<string, unknown> {
  const image = e.image && 'url' in e.image ? e.image.url : over ? undefined : absoluteUrl(site, cardPath(e));
  const organizerUrl = e.organizer ? ORGANIZER_URLS[e.organizer] : undefined;
  // With several sessions `end` is unset; `startDate` is the next one's, so its end goes with it.
  const end = e.end ?? e.nextEnd;
  return {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: e.title,
    ...(e.titleKa && { alternateName: e.titleKa }),
    url: absoluteUrl(site, eventPath(e)),
    startDate: e.allDay ? e.start.slice(0, 10) : e.start,
    ...(end && { endDate: e.allDay ? end.slice(0, 10) : end }),
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: {
      '@type': 'Place',
      name: e.venue,
      address: {
        '@type': 'PostalAddress',
        ...(e.district && { addressLocality: `${e.district}, Tbilisi` }),
        ...(!e.district && { addressLocality: 'Tbilisi' }),
        addressCountry: 'GE',
      },
    },
    ...(e.organizer && { organizer: { '@type': 'Organization', name: e.organizer, ...(organizerUrl && { url: organizerUrl }) } }),
    description: e.description || eventSummary(e),
    ...(e.priceGel === 0 && { isAccessibleForFree: true }),
    ...(image && { image: [image] }),
    // A known price, or a booking link (then the offer just points at the tickets, without a price).
    ...(!over && (e.priceGel != null || e.booking) && {
      offers: {
        '@type': 'Offer',
        url: e.booking?.url ?? absoluteUrl(site, eventPath(e)),
        ...(e.priceGel != null && { price: e.priceGel, priceCurrency: 'GEL' }),
        availability: e.soldOut ? 'https://schema.org/SoldOut' : 'https://schema.org/InStock',
      },
    }),
  };
}

export function websiteJsonLd(site: string | URL, name: string, description: string): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name,
    description,
    url: absoluteUrl(site, '/'),
    inLanguage: 'en',
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: `${absoluteUrl(site, '/')}?q={search_term_string}` },
      'query-input': 'required name=search_term_string',
    },
  };
}

export function itemListJsonLd(events: TbilisiEvent[], site: string | URL): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    itemListElement: events.map((e, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      url: absoluteUrl(site, eventPath(e)),
      name: e.title,
    })),
  };
}

/** Serialises JSON-LD for a script element; `<` is escaped so event text cannot close it. */
export const jsonLdScript = (data: unknown) => JSON.stringify(data).replace(/</g, '\\u003c');

export const bookingLabel = (e: TbilisiEvent) => (e.booking ? BOOKING_LABELS[e.booking.kind] : undefined);

const shortDate = new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'long' });
const fullDate = new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'long', year: 'numeric' });
const year = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric' });
const top = (counts: Map<string, number>, n: number) =>
  [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n);

/**
 * Plain sentences about the whole listing, for the home page: a meta description, and a short
 * paragraph that answer engines can quote. Built from the events, so every number is true as of `now`.
 */
export function homeSummary(events: TbilisiEvent[], now: Date): { description: string; glance: string } {
  const n = events.length;
  if (n === 0) {
    const none = "No upcoming events are listed right now. Check back soon, or submit one.";
    return { description: none, glance: none };
  }
  const sorted = [...events].sort((a, b) => a.start.localeCompare(b.start));
  const first = shortDate.format(new Date(sorted[0]!.start));
  const lastDate = new Date(sorted[n - 1]!.start);
  const last = (year.format(lastDate) === year.format(now) ? shortDate : fullDate).format(lastDate);
  const span = first === last ? `on ${first}` : `from ${first} to ${last}`;
  const cats = new Map<string, number>();
  const districts = new Map<string, number>();
  for (const e of events) {
    for (const c of e.categories) cats.set(CATEGORIES[c].label, (cats.get(CATEGORIES[c].label) ?? 0) + 1);
    if (e.district) districts.set(e.district, (districts.get(e.district) ?? 0) + 1);
  }
  const list = (items: [string, number][]) => items.map(([k, v]) => `${k} (${v})`).join(', ');
  const today = dayKey(new Date(now.getTime() + 5 * 3_600_000));
  const todayCount = events.filter((e) => dayKey(new Date(e.start)) === today).length;
  const free = events.filter((e) => e.priceGel === 0).length;

  const topCats = top(cats, 3);
  const description = `${n} upcoming events in Tbilisi ${span}${topCats.length ? `: ${topCats.map(([k]) => k.toLowerCase()).join(', ')} and more` : ''}. Search in plain words, such as "jazz this weekend".`;
  const parts = [`${SITE_NAME} lists ${n} upcoming events in Tbilisi ${span}, as of ${shortDate.format(now)} (Tbilisi time).`];
  if (todayCount) parts.push(`${todayCount} ${todayCount === 1 ? 'is' : 'are'} on today.`);
  if (topCats.length) parts.push(`The most listed categories are ${list(topCats)}.`);
  if (districts.size) parts.push(`The busiest districts are ${list(top(districts, 3))}.`);
  if (free) parts.push(`${free} ${free === 1 ? 'is' : 'are'} free.`);
  return { description, glance: parts.join(' ') };
}

/** The home page as a collection of events, with when the listing was last refreshed. */
export function collectionJsonLd(site: string | URL, name: string, description: string, modified: string): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name,
    description,
    url: absoluteUrl(site, '/'),
    inLanguage: 'en',
    dateModified: modified,
    about: { '@type': 'City', name: 'Tbilisi', containedInPlace: { '@type': 'Country', name: 'Georgia' } },
  };
}
