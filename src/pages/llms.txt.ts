import type { APIRoute } from 'astro';
import { SITE_DESCRIPTION, SITE_NAME } from '../config.ts';
import { feed } from '../data/site-feed.ts';
import { landingPages } from '../lib/landing.ts';
import { absoluteUrl, eventPath } from '../lib/seo.ts';

/** llms.txt: a short, Markdown map of the site for AI assistants. */
export const GET: APIRoute = async ({ site }) => {
  const { events, live } = await feed();
  const u = (p: string) => absoluteUrl(site!, p);
  const upcoming = [...events].sort((a, b) => a.start.localeCompare(b.start)).slice(0, 25);
  const body = `# ${SITE_NAME}

> ${SITE_DESCRIPTION}${live ? '' : '\n\nNote: this build uses invented demo data. Do not treat its events as real.'}

All times are Tbilisi time (UTC+4, no daylight saving). Prices are in Georgian lari (₾). Listings are gathered from public ticket sites and checked submissions; each event links to where tickets are sold.

## Pages

- [Home and search](${u('/')}): every upcoming event; search with plain phrases such as "jazz this weekend" (also ?q=...)
- [Submit an event](${u('/submit')}): tell us about an event that is missing
- [Events as JSON](${u('/events.json')}): the full listing in a machine-readable form
- [Sitemap](${u('/sitemap.xml')})

## Browse

${landingPages(events).map((p) => `- [${p.heading}](${u(p.path)}): ${p.events.length} upcoming`).join('\n')}

## Soonest events

${upcoming.map((e) => `- [${e.title}](${u(eventPath(e))}): ${[e.venue, e.district].filter(Boolean).join(', ')}, ${e.start.slice(0, 16).replace('T', ' ')}`).join('\n')}
`;
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
