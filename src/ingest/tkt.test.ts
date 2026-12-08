import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserRunRenderer, crawlTkt, parseShowPage, parseShowSitemap, showRef } from './tkt.ts';
import { mergeLanguages } from './common.ts';

// Synthetic rendered pages in the shape tkt.ge produces once its scripts have run: one JSON-LD
// event per session, its @id ending in #event-<session id>.

const EN_URL = 'https://tkt.ge/en/show/33586/keto-and-kote';
const KA_URL = 'https://tkt.ge/show/33586/qeto-da-kote';

function session(id: string, start: string, offer: Record<string, unknown>, lang: 'en' | 'ka' = 'en') {
  const en = lang === 'en';
  return {
    '@context': 'https://schema.org',
    '@type': 'MusicEvent',
    '@id': `${en ? EN_URL : KA_URL}#event-${id}`,
    name: en ? 'Keto and Kote' : 'ქეთო და კოტე',
    startDate: start,
    eventStatus: 'https://schema.org/EventScheduled',
    location: {
      '@type': 'Place',
      name: en ? 'Tbilisi Opera and Ballet Theatre' : 'თბილისის ოპერისა და ბალეტის თეატრი',
      address: { '@type': 'PostalAddress', streetAddress: '25 Shota Rustaveli Ave, Tbilisi', addressCountry: 'GE' },
      geo: { '@type': 'GeoCoordinates', latitude: 41.6984, longitude: 44.7984 },
    },
    offers: { '@type': 'Offer', priceCurrency: 'GEL', ...offer },
    image: ['https://static.tkt.ge/img/cover.jpg'],
  };
}

const ld = (value: unknown) => `<script type="application/ld+json">${JSON.stringify(value)}</script>`;
const breadcrumbs = ld({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [] });

function renderedPage(lang: 'en' | 'ka' = 'en'): string {
  return `<!DOCTYPE html><html><head>${breadcrumbs}
    ${ld(session('510100', '2026-12-10T15:00:00Z', { price: '20.00', availability: 'https://schema.org/SoldOut' }, lang))}
    ${ld(session('509540', '2026-12-11T15:00:00Z', { availability: 'https://schema.org/InStock' }, lang))}
    </head><body></body></html>`;
}

test('show URLs give language, show id and slug; other pages and languages are skipped', () => {
  assert.deepEqual(showRef(EN_URL), { url: EN_URL, lang: 'en', showId: '33586', slug: 'keto-and-kote' });
  assert.equal(showRef(KA_URL)?.lang, 'ka');
  assert.equal(showRef('https://tkt.ge/ru/show/1/x')?.lang, 'ru');
  assert.equal(showRef('https://tkt.ge/az/show/1/x'), null);
  assert.equal(showRef('https://tkt.ge/en/theatre/rustaveli-theatre'), null);
  assert.equal(showRef('https://example.com/en/show/1/x'), null);
});

test('sitemaps keep only show pages', () => {
  const xml = `<urlset><url><loc>https://tkt.ge/en/theatre</loc></url>
    <url><loc>https://tkt.ge/en/theatre/rustaveli-theatre</loc></url>
    <url><loc>https://tkt.ge/en/show/9374/jeans-generation</loc></url></urlset>`;
  assert.deepEqual(
    parseShowSitemap(xml).map((r) => r.showId),
    ['9374'],
  );
});

test('a rendered page gives one record per session, keyed by the session id', () => {
  const records = parseShowPage(renderedPage(), EN_URL, 'opera');
  assert.equal(records.length, 2);
  assert.deepEqual(records[0], {
    source: 'tkt.ge',
    sourceId: 'show/33586#510100',
    url: EN_URL,
    title: { en: 'Keto and Kote' },
    sourceCategory: 'opera',
    start: '2026-12-10T19:00:00+04:00',
    venue: { en: 'Tbilisi Opera and Ballet Theatre' },
    venueAddress: { en: '25 Shota Rustaveli Ave, Tbilisi' },
    geo: { lat: 41.6984, lng: 44.7984 },
    priceMinGel: 20,
    priceMaxGel: 20,
    soldOut: true,
    status: 'scheduled',
    imageUrl: 'https://static.tkt.ge/img/cover.jpg',
  });
  // A session on sale with no price shown keeps the price out rather than inventing one.
  assert.equal(records[1]?.priceMinGel, undefined);
  assert.equal(records[1]?.soldOut, false);
});

test('Georgian and English pages share session ids and merge', () => {
  const merged = mergeLanguages([...parseShowPage(renderedPage('en'), EN_URL), ...parseShowPage(renderedPage('ka'), KA_URL)]);
  assert.equal(merged.length, 2);
  assert.deepEqual(merged[0]?.title, { en: 'Keto and Kote', ka: 'ქეთო და კოტე' });
  assert.deepEqual(merged[0]?.venue, { en: 'Tbilisi Opera and Ballet Theatre', ka: 'თბილისის ოპერისა და ბალეტის თეატრი' });
  assert.equal(merged[0]?.url, EN_URL);
});

test('price ranges from AggregateOffer, @graph and arrays are understood', () => {
  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        ...session('1', '2026-12-20T16:00:00Z', {}),
        '@type': 'TheaterEvent',
        offers: [{ '@type': 'AggregateOffer', lowPrice: '15', highPrice: '45', availability: 'https://schema.org/InStock' }],
      },
    ],
  };
  const [record] = parseShowPage(ld(graph), EN_URL);
  assert.equal(record?.priceMinGel, 15);
  assert.equal(record?.priceMaxGel, 45);
});

test('an unrendered shell or a page without events gives nothing', () => {
  assert.deepEqual(parseShowPage('<html><head></head><body><div id="__next"></div></body></html>', EN_URL), []);
  assert.deepEqual(parseShowPage(breadcrumbs, EN_URL), []);
  assert.deepEqual(parseShowPage(renderedPage(), 'https://tkt.ge/en/theatre'), []);
});

test('browserRunRenderer posts the URL and unwraps the HTML', async () => {
  let sent: { url: string; init?: RequestInit } | undefined;
  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    sent = { url: String(input), init };
    return Response.json({ success: true, errors: [], result: '<html>ok</html>' });
  }) as typeof fetch;
  const render = browserRunRenderer({ accountId: 'acc', apiToken: 'tok', fetch: fakeFetch });
  assert.equal(await render(EN_URL), '<html>ok</html>');
  assert.equal(sent?.url, 'https://api.cloudflare.com/client/v4/accounts/acc/browser-run/content');
  assert.equal(new Headers(sent?.init?.headers).get('authorization'), 'Bearer tok');
  assert.equal(JSON.parse(String(sent?.init?.body)).url, EN_URL);

  const failing = browserRunRenderer({
    accountId: 'acc',
    apiToken: 'tok',
    fetch: (async () => Response.json({ success: false, errors: [{ message: 'nope' }] })) as typeof fetch,
  });
  await assert.rejects(failing(EN_URL), /no HTML/);
});

test('crawl reads sitemaps per language, renders each show once and drops past sessions', async () => {
  const sitemaps: Record<string, string> = {
    'https://tkt.ge/en/opera/sitemap.xml': `<urlset><url><loc>${EN_URL}</loc></url></urlset>`,
    'https://tkt.ge/en/newyear/sitemap.xml': `<urlset><url><loc>${EN_URL}</loc></url>
      <url><loc>https://tkt.ge/en/show/2/broken</loc></url></urlset>`,
    'https://tkt.ge/opera/sitemap.xml': `<urlset><url><loc>${KA_URL}</loc></url></urlset>`,
    'https://tkt.ge/newyear/sitemap.xml': '<urlset></urlset>',
  };
  const fakeFetch = (async (input: string | URL | Request) => {
    const body = sitemaps[String(input)];
    return new Response(body ?? 'not found', { status: body ? 200 : 404 });
  }) as typeof fetch;
  const rendered: string[] = [];
  const render = async (url: string) => {
    rendered.push(url);
    if (url === EN_URL) return renderedPage('en');
    if (url === KA_URL) return renderedPage('ka');
    throw new Error('render failed');
  };
  const failed: string[] = [];
  const events = await crawlTkt({
    render,
    fetch: fakeFetch,
    categories: ['opera', 'newyear'],
    delayMs: 0,
    now: new Date('2026-12-10T20:00:00Z'),
    onError: (url) => failed.push(url),
  });

  // Listed twice in English, rendered once; each language rendered next to the other.
  assert.deepEqual(rendered, [EN_URL, KA_URL, 'https://tkt.ge/en/show/2/broken']);
  assert.deepEqual(failed, ['https://tkt.ge/en/show/2/broken']);
  // The 10 December session started before `now`; 11 December remains, from the first category found.
  assert.equal(events.length, 1);
  assert.equal(events[0]?.sourceId, 'show/33586#509540');
  assert.equal(events[0]?.sourceCategory, 'opera');
  assert.deepEqual(events[0]?.title, { en: 'Keto and Kote', ka: 'ქეთო და კოტე' });
});
