import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  crawlBiletebi,
  decodeFlight,
  flightRows,
  mergeLanguages,
  parseEventPage,
  parseEventSitemap,
  toTbilisiTime,
} from './biletebi.ts';

// Synthetic pages in the shape biletebi.ge serves: React Server Components rows pushed into
// `self.__next_f`, with text rows whose length is a hex count of UTF-8 bytes.

const byteLength = (s: string) => new TextEncoder().encode(s).length;
const textRow = (id: string, text: string) => `${id}:T${byteLength(text).toString(16)},${text}`;
const jsonRow = (id: string, value: unknown) => `${id}:${JSON.stringify(value)}\n`;

/** Wraps a payload in a page, split across two pushes as the real pages are. */
function page(flight: string): string {
  const mid = Math.floor(flight.length / 2);
  const push = (chunk: unknown) => `<script>self.__next_f.push(${JSON.stringify(chunk)})</script>`;
  return `<!DOCTYPE html><html><body>${push([0])}${push([1, flight.slice(0, mid)])}${push([1, flight.slice(mid)])}</body></html>`;
}

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Event',
  name: 'Jeans Generation 14+',
  startDate: '2026-12-15T15:00:00.000Z',
  endDate: '2026-12-15T15:00:00.000Z',
  eventStatus: 'https://schema.org/EventScheduled',
  location: { '@type': 'Place', name: 'Liberty Theatre' },
  offers: [
    { '@type': 'Offer', price: '24.99', priceCurrency: 'GEL', availability: 'https://schema.org/SoldOut' },
    { '@type': 'Offer', price: '39.99', priceCurrency: 'GEL', availability: 'https://schema.org/SoldOut' },
  ],
  image: 'https://static.biletebi.ge/cover.webp',
};

const jsonLdRow = (id: string) =>
  jsonRow(id, ['$', '$L48', null, { id: 'event-jsonld', type: 'application/ld+json', dangerouslySetInnerHTML: { __html: '$49' } }]);

function eventData(title: string, location: string) {
  return {
    id: '00000000-0000-0000-0000-000000000001',
    slug: 'jinsebis-taoba-14',
    title,
    mainCategorySlug: 'theatres',
    locationTitle: location,
    coverUrl: 'https://static.biletebi.ge/cover.webp',
    startsAt: '2026-12-15T15:00:00Z',
    endsAt: '2026-12-29T15:00:00Z',
    minPrice: 0,
    events: [
      // Two ticket types for the same show: one session.
      { id: 'a', startsAt: '2026-12-15T15:00:00Z', minPrice: 24.99, maxPrice: 24.99, isSoldOut: true },
      { id: 'b', startsAt: '2026-12-15T15:00:00Z', minPrice: 39.99, maxPrice: 39.99, isSoldOut: false },
      { id: 'c', startsAt: '2026-12-29T15:00:00Z', minPrice: 24.99, maxPrice: 39.99, isSoldOut: true },
    ],
  };
}

const EN_URL = 'https://biletebi.ge/en/theatres/jinsebis-taoba-14';
const KA_URL = 'https://biletebi.ge/theatres/jinsebis-taoba-14';

const enPage = page(
  jsonRow('0', ['$', 'html', null, {}]) +
    textRow('49', JSON.stringify(jsonLd)) +
    jsonLdRow('4a') +
    jsonRow('4b', ['$', '$L4c', null, { eventData: eventData('Jeans Generation 14+', 'Liberty Theatre') }]),
);

// The Georgian page keeps its title in a text row and points to it, as long strings are sent.
const kaPage = page(
  textRow('4d', 'ჯინსების თაობა 14 +') +
    textRow('49', JSON.stringify({ ...jsonLd, name: 'ჯინსების თაობა 14 +' })) +
    jsonLdRow('4a') +
    jsonRow('4b', ['$', '$L4c', null, { eventData: eventData('$4d', 'თავისუფალი თეატრი') }]),
);

test('text rows are cut by UTF-8 byte length, so Georgian text does not shift later rows', () => {
  const flight = textRow('1', 'ჯინსები') + jsonRow('2', { ok: true }) + textRow('3', 'abc');
  const rows = flightRows(flight);
  assert.equal(rows.get('1'), 'ჯინსები');
  assert.equal(rows.get('2'), '{"ok":true}');
  assert.equal(rows.get('3'), 'abc');
});

test('pushes are joined in order and non-string pushes ignored', () => {
  assert.equal(decodeFlight(page('0:"hello"\n')), '0:"hello"\n');
});

test('times become Tbilisi time with the offset', () => {
  assert.equal(toTbilisiTime('2026-12-08T18:00:00Z'), '2026-12-08T22:00:00+04:00');
  assert.equal(toTbilisiTime('2026-12-31T22:30:00.000Z'), '2027-01-01T02:30:00+04:00');
  assert.equal(toTbilisiTime('not a date'), undefined);
});

test('eventData gives one record per showtime, ticket types grouped', () => {
  const records = parseEventPage(enPage, EN_URL);
  assert.equal(records.length, 2);
  const [first, second] = records;
  assert.deepEqual(first, {
    source: 'biletebi.ge',
    sourceId: 'theatres/jinsebis-taoba-14@2026-12-15T19:00:00+04:00',
    url: EN_URL,
    title: { en: 'Jeans Generation 14+' },
    sourceCategory: 'theatres',
    start: '2026-12-15T19:00:00+04:00',
    venue: { en: 'Liberty Theatre' },
    priceMinGel: 24.99,
    priceMaxGel: 39.99,
    // Sold out only when every ticket type is.
    soldOut: false,
    status: 'scheduled',
    imageUrl: 'https://static.biletebi.ge/cover.webp',
  });
  assert.equal(second?.start, '2026-12-29T19:00:00+04:00');
  assert.equal(second?.soldOut, true);
  // The event-level end spans all sessions, so no session gets it.
  assert.equal(first?.end, undefined);
});

test('Georgian and English pages merge into one record with both titles', () => {
  const merged = mergeLanguages([...parseEventPage(enPage, EN_URL), ...parseEventPage(kaPage, KA_URL)]);
  assert.equal(merged.length, 2);
  assert.deepEqual(merged[0]?.title, { en: 'Jeans Generation 14+', ka: 'ჯინსების თაობა 14 +' });
  assert.deepEqual(merged[0]?.venue, { en: 'Liberty Theatre', ka: 'თავისუფალი თეატრი' });
  assert.equal(merged[0]?.url, EN_URL);
});

test('falls back to JSON-LD when the page has no eventData', () => {
  const records = parseEventPage(page(textRow('49', JSON.stringify(jsonLd)) + jsonLdRow('4a')), EN_URL);
  assert.equal(records.length, 1);
  assert.equal(records[0]?.start, '2026-12-15T19:00:00+04:00');
  assert.equal(records[0]?.priceMinGel, 24.99);
  assert.equal(records[0]?.priceMaxGel, 39.99);
  assert.equal(records[0]?.soldOut, true);
  assert.deepEqual(records[0]?.venue, { en: 'Liberty Theatre' });
});

test('also reads JSON-LD from a plain script tag', () => {
  const html = `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>`;
  assert.equal(parseEventPage(html, EN_URL)[0]?.title.en, 'Jeans Generation 14+');
});

test('a cancelled event keeps its status', () => {
  const cancelled = { ...jsonLd, eventStatus: 'https://schema.org/EventCancelled' };
  const html = page(textRow('49', JSON.stringify(cancelled)) + jsonLdRow('4a'));
  assert.equal(parseEventPage(html, EN_URL)[0]?.status, 'cancelled');
});

test('a page with no event, or a URL that is not an event page, gives nothing', () => {
  assert.deepEqual(parseEventPage('<html></html>', EN_URL), []);
  assert.deepEqual(parseEventPage(enPage, 'https://biletebi.ge/en/theatres'), []);
});

test('sitemaps list event pages in both languages and skip category pages', () => {
  const xml = `<?xml version="1.0"?><urlset>
    <url><loc>https://biletebi.ge/concerts</loc></url>
    <url><loc>https://biletebi.ge/en/concerts</loc></url>
    <url><loc>https://biletebi.ge/concerts/taemin</loc><lastmod>2026-12-08</lastmod></url>
    <url><loc>https://biletebi.ge/en/concerts/rock&amp;roll</loc></url>
  </urlset>`;
  assert.deepEqual(parseEventSitemap(xml), [
    { url: 'https://biletebi.ge/concerts/taemin', lang: 'ka', category: 'concerts', slug: 'taemin' },
    { url: 'https://biletebi.ge/en/concerts/rock&roll', lang: 'en', category: 'concerts', slug: 'rock&roll' },
  ]);
});

test('crawl follows chosen sitemaps, reports failures and drops past sessions', async () => {
  const site: Record<string, string> = {
    'https://biletebi.ge/sitemaps/sitemaps.xml': `<sitemapindex>
      <sitemap><loc>https://biletebi.ge/sitemaps/theatres.xml</loc></sitemap>
      <sitemap><loc>https://biletebi.ge/sitemaps/railway.xml</loc></sitemap></sitemapindex>`,
    'https://biletebi.ge/sitemaps/theatres.xml': `<urlset>
      <url><loc>${EN_URL}</loc></url><url><loc>${KA_URL}</loc></url>
      <url><loc>https://biletebi.ge/en/theatres/gone</loc></url></urlset>`,
    [EN_URL]: enPage,
    [KA_URL]: kaPage,
  };
  const requested: string[] = [];
  const fakeFetch = (async (input: string | URL | Request) => {
    const url = String(input);
    requested.push(url);
    const body = site[url];
    return new Response(body ?? 'not found', { status: body ? 200 : 404 });
  }) as typeof fetch;

  const failed: string[] = [];
  const events = await crawlBiletebi({
    fetch: fakeFetch,
    categories: ['theatres'],
    delayMs: 0,
    now: new Date('2026-12-20T00:00:00Z'),
    onError: (url) => failed.push(url),
  });

  assert.ok(!requested.some((u) => u.includes('railway')));
  assert.deepEqual(failed, ['https://biletebi.ge/en/theatres/gone']);
  // The 15 December show has passed; the 29 December one remains, in both languages.
  assert.equal(events.length, 1);
  assert.equal(events[0]?.start, '2026-12-29T19:00:00+04:00');
  assert.deepEqual(events[0]?.title, { en: 'Jeans Generation 14+', ka: 'ჯინსების თაობა 14 +' });
});
