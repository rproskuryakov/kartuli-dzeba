/** Category and district landing pages: which exist, their paths and their text. Pure functions. */
import { SITE_NAME } from '../config.ts';
import { CATEGORIES, DISTRICTS, type TbilisiEvent } from '../data/events.ts';

export interface Landing {
  kind: 'category' | 'district';
  slug: string;
  label: string;
  path: string;
  /** Upcoming events on this page, soonest first. */
  events: TbilisiEvent[];
  title: string;
  heading: string;
  description: string;
}

export const districtSlug = (d: string) => d.toLowerCase().replace(/[^a-z0-9]+/g, '-');

const bySoonest = (a: TbilisiEvent, b: TbilisiEvent) => a.start.localeCompare(b.start);

function text(kind: Landing['kind'], label: string, events: TbilisiEvent[]) {
  const n = events.length;
  const noun = n === 1 ? 'event' : 'events';
  const names = events.slice(0, 3).map((e) => e.title).join(', ');
  const heading = kind === 'category' ? `${label} events in Tbilisi` : `Events in ${label}, Tbilisi`;
  const what = kind === 'category' ? `upcoming ${label.toLowerCase()} ${noun} in Tbilisi` : `upcoming ${noun} in ${label}, Tbilisi`;
  return {
    heading,
    title: `${heading} · ${SITE_NAME}`,
    description: `${n} ${what}, soonest first: ${names}${n > 3 ? ' and more' : ''}.`,
  };
}

/** One page per category and district that has at least one event, so no page is empty. */
export function landingPages(events: TbilisiEvent[]): Landing[] {
  const sorted = [...events].sort(bySoonest);
  const out: Landing[] = [];
  for (const [slug, { label }] of Object.entries(CATEGORIES)) {
    const list = sorted.filter((e) => e.categories.includes(slug as keyof typeof CATEGORIES));
    if (list.length) out.push({ kind: 'category', slug, label, path: `/category/${slug}/`, events: list, ...text('category', label, list) });
  }
  for (const label of DISTRICTS) {
    const list = sorted.filter((e) => e.district === label);
    const slug = districtSlug(label);
    if (list.length) out.push({ kind: 'district', slug, label, path: `/district/${slug}/`, events: list, ...text('district', label, list) });
  }
  return out;
}
