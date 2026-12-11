/**
 * The Instagram carousel for a digest: a cover, list slides of three events each, and a closing
 * slide, plus the caption. Pure data (plain erasable TypeScript) so it is tested; the drawing is
 * in `scripts/carousel-render.ts`, the CLI in `scripts/telegram-digest.ts --slides`.
 * Uses the same picks as the Telegram digest (`pickDigest`).
 */
import { digestWindow, type DigestKind, type Pick } from './digest.ts';

export const PER_SLIDE = 3;

export interface SlideRow {
  /** "MUSIC · Fri 11 Dec · 21:30" */
  label: string;
  title: string;
  /** "Paper Box Bar · Sololaki · from ₾50" */
  meta: string;
}

export type Slide =
  | { kind: 'cover'; heading: string; sub: string; count: number }
  | { kind: 'list'; rows: SlideRow[] }
  | { kind: 'outro'; handle?: string };

const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tbilisi', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dayShort = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tbilisi', weekday: 'short', day: 'numeric', month: 'short' });
const dayLong = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tbilisi', weekday: 'long', day: 'numeric', month: 'long' });

const LABELS: Record<string, string> = {
  music: 'MUSIC', nightlife: 'NIGHTLIFE', comedy: 'COMEDY', art: 'ART', talks: 'TALKS', lecture: 'LECTURES', tour: 'TOURS', outdoors: 'OUTDOORS',
  theatre: 'THEATRE', family: 'FAMILY', film: 'FILM', market: 'MARKET', food: 'FOOD & DRINK', sport: 'SPORT',
};
const EMOJI: Record<string, string> = {
  music: '🎵', nightlife: '🪩', comedy: '😄', art: '🎨', talks: '🎙', lecture: '🎓', tour: '🚶', outdoors: '🥾', theatre: '🎭', family: '👨‍👩‍👧', film: '🎬',
};

/** "1984 Jazz Club - 37 Rustaveli Avenue" → "1984 Jazz Club": a street address does not belong on a slide. */
export function cleanVenue(venue: string): string {
  const [name, rest] = venue.split(/\s+[-–—]\s+/, 2);
  return rest && /\d/.test(rest) && name.length > 2 ? name.trim() : venue.trim();
}

const priceText = (p: number | null) => (p === null ? '' : p === 0 ? 'Free' : `from ₾${p}`);

export function slideRows(kind: DigestKind, picks: Pick[]): SlideRow[] {
  return picks.map(({ event, at }) => {
    const cat = event.categories[0] ?? '';
    const when = kind === 'today' ? time.format(at) : `${dayShort.format(at)} · ${time.format(at)}`;
    return {
      label: [LABELS[cat], when].filter(Boolean).join(' · '),
      title: event.title.trim(),
      meta: [cleanVenue(event.venue), event.district, priceText(event.priceGel)].filter(Boolean).join(' · '),
    };
  });
}

export function buildSlides(kind: DigestKind, picks: Pick[], now: Date, handle?: string): Slide[] {
  if (picks.length === 0) return [];
  const rows = slideRows(kind, picks);
  const lists: Slide[] = [];
  for (let i = 0; i < rows.length; i += PER_SLIDE) lists.push({ kind: 'list', rows: rows.slice(i, i + PER_SLIDE) });
  const sub =
    kind === 'today'
      ? dayLong.format(now)
      : `${dayShort.format(digestWindow(kind, now).from)} – ${dayShort.format(new Date(digestWindow(kind, now).to.getTime() - 6 * 3_600_000))}`;
  return [
    { kind: 'cover', heading: kind === 'today' ? 'Today in Tbilisi' : 'This weekend in Tbilisi', sub, count: picks.length },
    ...lists,
    { kind: 'outro', handle },
  ];
}

export function buildCaption(kind: DigestKind, picks: Pick[], now: Date, siteUrl: string, handle?: string): string {
  const head = kind === 'today' ? `Today in Tbilisi · ${dayShort.format(now)} 🇬🇪` : 'This weekend in Tbilisi 🇬🇪';
  const lines = picks.map(({ event, at }) => {
    const when = kind === 'today' ? time.format(at) : `${dayShort.format(at)} ${time.format(at)}`;
    const p = priceText(event.priceGel);
    return `${EMOJI[event.categories[0] ?? ''] ?? '•'} ${when} – ${event.title.trim()} @ ${cleanVenue(event.venue)}${p ? ` (${p})` : ''}`;
  });
  const site = siteUrl.replace(/^https?:\/\//, '');
  return [
    head,
    '',
    ...lines,
    '',
    `Every event has its own page with venue, price and booking link: ${site} (link in bio).`,
    handle ? `Follow ${handle} for more.` : '',
    '',
    '#tbilisi #tbilisievents #georgia #thingstodointbilisi #tbilisiexpats #expatsingeorgia #tbilisinightlife',
  ]
    .filter((l, i, a) => l !== '' || (a[i - 1] !== '' && i < a.length - 1))
    .join('\n');
}
