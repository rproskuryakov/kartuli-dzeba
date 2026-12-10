/** Structured data and plain-text summaries for search engines and AI answer engines. Pure functions. */
import { BOOKING_LABELS, CATEGORIES, type TbilisiEvent } from '../data/events.ts';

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

/** schema.org Event, for Google's event rich results and for answer engines. */
export function eventJsonLd(e: TbilisiEvent, site: string | URL): Record<string, unknown> {
  const image = e.image && 'url' in e.image ? e.image.url : undefined;
  const offerUrl = e.booking?.url ?? absoluteUrl(site, eventPath(e));
  return {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: e.title,
    ...(e.titleKa && { alternateName: e.titleKa }),
    url: absoluteUrl(site, eventPath(e)),
    startDate: e.start,
    ...(e.end && { endDate: e.end }),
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
    description: e.description || eventSummary(e),
    ...(image && { image: [image] }),
    ...(e.priceGel != null && {
      offers: {
        '@type': 'Offer',
        url: offerUrl,
        price: e.priceGel,
        priceCurrency: 'GEL',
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
