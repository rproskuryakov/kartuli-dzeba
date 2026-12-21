import type { APIRoute } from 'astro';
import { feed } from '../data/site-feed.ts';
import { absoluteUrl, eventPath, eventSummary } from '../lib/seo.ts';

/** The listings as plain JSON, for assistants and scripts that would rather not parse HTML. */
export const GET: APIRoute = async ({ site }) => {
  const { events, now, live } = await feed();
  const body = {
    city: 'Tbilisi',
    timezone: 'Asia/Tbilisi',
    generatedAt: now,
    // Fixture data is invented; consumers must not present it as real.
    demo: !live,
    events: events.map((e) => ({
      title: e.title,
      titleKa: e.titleKa,
      start: e.start,
      end: e.end,
      allDay: e.allDay ?? false,
      otherStarts: e.moreStarts,
      venue: e.venue,
      district: e.district,
      categories: e.categories,
      priceGel: e.priceGel,
      soldOut: e.soldOut ?? false,
      featured: e.featured ?? false,
      summary: eventSummary(e),
      url: absoluteUrl(site!, eventPath(e)),
      bookingUrl: e.booking?.url,
    })),
  };
  return new Response(JSON.stringify(body, null, 2), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
