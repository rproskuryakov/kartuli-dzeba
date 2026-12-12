import type { APIRoute } from 'astro';
import { feed } from '../data/site-feed.ts';

/** AI assistants and search crawlers we welcome by name, so the intent is explicit. */
const BOTS = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Google-Extended'];

export const GET: APIRoute = async ({ site }) => {
  const { live } = await feed();
  // Demo data is invented: keep it out of every index.
  const body = live
    ? [
        ...BOTS.map((b) => `User-agent: ${b}\nAllow: /\n`),
        'User-agent: *',
        'Disallow: /calendar/',
        'Allow: /',
        '',
        `Sitemap: ${new URL('/sitemap.xml', site).href}`,
        '',
      ].join('\n')
    : 'User-agent: *\nDisallow: /\n';
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
