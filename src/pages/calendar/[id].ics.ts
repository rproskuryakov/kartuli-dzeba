import type { APIRoute, GetStaticPaths } from 'astro';
import type { TbilisiEvent } from '../../data/events.ts';
import { feed } from '../../data/site-feed.ts';
import { toIcs } from '../../lib/calendar.ts';

/** One downloadable .ics file per event, generated at build time: /calendar/<id>.ics */
export const getStaticPaths = (async () => {
  const { events, now } = await feed();
  return events.map((event) => ({ params: { id: event.id }, props: { event, now } }));
}) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props }) => {
  const { event, now } = props as { event: TbilisiEvent; now: string };
  return new Response(toIcs(event, new Date(now)), {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8' },
  });
};
