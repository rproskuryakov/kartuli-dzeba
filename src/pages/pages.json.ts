import type { APIRoute } from 'astro';
import { feed } from '../data/site-feed.ts';
import { landingPages } from '../lib/landing.ts';

/**
 * Which pages this build has, for `scripts/log-deploy.ts`, which reads it from the live site after a
 * deploy. Ended events are only counted: the log already has them from when they were on.
 */
export const GET: APIRoute = async () => {
  const { events, ended, now, live } = await feed();
  const body = {
    builtAt: now,
    demo: !live,
    ended: ended.length,
    landing: landingPages(events).map((p) => p.path),
    events: events.map((e) => ({
      id: e.id,
      title: e.title,
      sessions: [e.start, ...(e.moreStarts ?? [])],
      end: e.end,
      aliases: e.aliases,
    })),
  };
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
