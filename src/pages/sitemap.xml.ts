import type { APIRoute } from 'astro';
import { feed } from '../data/site-feed.ts';
import { landingPages } from '../lib/landing.ts';
import { eventPath } from '../lib/seo.ts';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const GET: APIRoute = async ({ site }) => {
  const { events } = await feed();
  const paths = ['/', '/submit', '/privacy', ...landingPages(events).map((p) => p.path), ...events.map(eventPath)];
  // No <lastmod>: we don't know when a page last changed, and the build date on every page says nothing.
  const urls = paths
    .map((p) => `  <url><loc>${esc(new URL(p, site).href)}</loc></url>`)
    .join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
