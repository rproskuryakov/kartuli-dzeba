import type { APIRoute, GetStaticPaths } from 'astro';
import { EVENTS, MOCK_NOW } from '../../data/events.ts';
import { toIcs } from '../../lib/calendar.ts';

/** One downloadable .ics file per event, generated at build time: /calendar/<id>.ics */
export const getStaticPaths = (() => EVENTS.map((event) => ({ params: { id: event.id }, props: { event } }))) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props }) => {
  const { event } = props as { event: (typeof EVENTS)[number] };
  return new Response(toIcs(event, new Date(MOCK_NOW)), {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8' },
  });
};
