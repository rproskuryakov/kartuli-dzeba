/**
 * A 1200×675 title card for each event without a picture, used in its structured data and link
 * previews, so both show something about that event rather than nothing.
 */
import type { APIRoute, GetStaticPaths } from 'astro';
import satori from 'satori';
import sharp from 'sharp';
import { SITE_NAME } from '../../config.ts';
import type { TbilisiEvent } from '../../data/events.ts';
import { feed } from '../../data/site-feed.ts';
import { FAMILY, fonts } from '../../lib/card-fonts.ts';

export const getStaticPaths = (async () => {
  const { events } = await feed();
  return events
    .filter((e) => !(e.image && 'url' in e.image))
    .map((event) => ({ params: { id: event.id }, props: { event } }));
}) satisfies GetStaticPaths;

const el = (style: Record<string, unknown>, children: unknown) => ({
  type: 'div',
  props: { style: { display: 'flex', ...style }, children },
});

export const GET: APIRoute = async ({ props }) => {
  const e = props.event as TbilisiEvent;
  const date = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Tbilisi',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    ...(!e.allDay && { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
  }).format(new Date(e.start));
  // The fonts have no emoji.
  const title = e.title.replace(/[\p{Extended_Pictographic}️]/gu, '').trim();
  // Padding goes on an inner box with a set size: on the root, satori adds it to the width.
  const tree = el({ width: 1200, height: 675, background: '#4a0f1f', color: '#f5efe6', fontFamily: FAMILY }, [
    el({ width: 1056, height: 531, margin: 72, flexDirection: 'column', justifyContent: 'space-between' }, [
      el({ color: '#e8a33d', fontSize: 34, fontWeight: 700 }, date),
      el({ display: 'block', width: 1056, fontSize: 60, fontWeight: 700, lineHeight: 1.2, lineClamp: 3, overflow: 'hidden' }, title),
      el({ flexDirection: 'column', fontSize: 34 }, [
        el({ display: 'block', width: 1056, lineClamp: 1, overflow: 'hidden' }, [e.venue, e.district, 'Tbilisi'].filter(Boolean).join(', ')),
        el({ color: '#e8a33d', fontWeight: 700, marginTop: 20 }, SITE_NAME),
      ]),
    ]),
  ]);
  const svg = await satori(tree as never, { width: 1200, height: 675, fonts });
  const png = await sharp(Buffer.from(svg)).png({ palette: true }).toBuffer();
  return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });
};
