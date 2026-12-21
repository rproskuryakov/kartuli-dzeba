/**
 * The Telegram digests: a short, curated list of what is on today or this weekend, built from the
 * public `events.json`. Pure functions (plain erasable TypeScript) so they are tested; the posting
 * script is `scripts/telegram-digest.ts`. All times are Tbilisi time (UTC+4, no DST).
 */

export interface FeedEvent {
  title: string;
  start: string;
  otherStarts?: string[];
  venue: string;
  district?: string;
  categories: string[];
  priceGel: number | null;
  soldOut: boolean;
  /** Dates only (museums, exhibitions, multi-day runs): `start` is the 05:00 placeholder, not a time. */
  allDay?: boolean;
  /** Studio-featured or carousel-picked events are preferred. */
  featured?: boolean;
  url: string;
}

export type DigestKind = 'today' | 'weekend';

export interface Pick {
  event: FeedEvent;
  at: Date;
}

const HOUR = 3_600_000;
const TZ_OFFSET = 4 * HOUR;
/** A "day" runs until 05:00 the next morning, like the site's date filters. */
const DAY_ENDS_AT = 5;
const MAX_PICKS: Record<DigestKind, number> = { today: 8, weekend: 10 };
const MAX_PER_CATEGORY = 3;
/** Talks, courses and conferences are rarely what a weekend list is for: at most one. */
const CATEGORY_CAPS: Record<string, number> = { talks: 1, lecture: 1, tour: 1 };
/** A weekend spans three evenings; no single day takes more than this many picks. */
const MAX_PER_DAY = 4;
/** Cinemas have dozens of showings; one film is a pick, more would crowd everything else out. */
const MAX_FILMS = 1;

/** A moment shifted so that the UTC getters read Tbilisi wall-clock time. */
const wall = (d: Date) => new Date(d.getTime() + TZ_OFFSET);
/** Tbilisi wall-clock midnight (as a real instant) of the day `d` falls on. */
const startOfDay = (d: Date) => new Date(Math.floor(wall(d).getTime() / (24 * HOUR)) * 24 * HOUR - TZ_OFFSET);

export function digestWindow(kind: DigestKind, now: Date): { from: Date; to: Date } {
  const midnight = startOfDay(now);
  if (kind === 'today') return { from: now, to: new Date(midnight.getTime() + (24 + DAY_ENDS_AT) * HOUR) };
  // Friday evening to Monday 05:00. Midweek that is the coming weekend; on Fri to Sun, the current one.
  const dow = wall(now).getUTCDay(); // 0 Sunday … 6 Saturday
  const sinceFriday = dow === 5 ? 0 : dow === 6 ? 1 : dow === 0 ? 2 : -((5 - dow + 7) % 7);
  const friday = new Date(midnight.getTime() - sinceFriday * 24 * HOUR);
  const from = new Date(Math.max(now.getTime(), friday.getTime() + 17 * HOUR));
  return { from, to: new Date(friday.getTime() + (3 * 24 + DAY_ENDS_AT) * HOUR) };
}

/** The calendar day a session counts for: a late-night one belongs to the evening it started. */
const dayKey = (d: Date) => wall(new Date(d.getTime() - DAY_ENDS_AT * HOUR)).toISOString().slice(0, 10);

/** From 17:00 until the day ends at 05:00. */
const EVENING_FROM = 17;
const isEvening = (d: Date) => {
  const h = wall(d).getUTCHours();
  return h >= EVENING_FROM || h < DAY_ENDS_AT;
};

/** A venue name for comparing listings: case, punctuation and "theater" against "theatre" ignored. */
const venueKey = (v: string) =>
  v.toLowerCase().replace(/theater/g, 'theatre').replace(/[^\p{L}\p{N}]+/gu, '');

/** Chooses what goes into a digest: one session per title, spread over categories, soonest first. */
export function pickDigest(events: FeedEvent[], kind: DigestKind, now: Date): Pick[] {
  const { from, to } = digestWindow(kind, now);
  const candidates: Pick[] = [];
  const seen = new Set<string>();
  for (const event of events) {
    // All-day listings have no time to post, and the standing ones (museums) crowd out the evening.
    if (event.soldOut || event.allDay) continue;
    const at = [event.start, ...(event.otherStarts ?? [])]
      .map((s) => new Date(s))
      .filter((d) => d >= from && d < to)
      .sort((a, b) => a.getTime() - b.getTime())[0];
    if (!at) continue;
    // One session per title, and one listing per venue and start: sources list the same show under
    // different titles ("I see the sun" / "I can see the Sun").
    const key = event.title.trim().toLowerCase();
    const slot = `${venueKey(event.venue)}|${at.getTime()}`;
    if (seen.has(key) || seen.has(slot)) continue;
    seen.add(key);
    seen.add(slot);
    candidates.push({ event, at });
  }
  // Featured first, then events with a known price (a sign of a real, bookable listing), then, for
  // today, the evening (daytime listings such as aquaparks and workshops would otherwise fill every
  // slot of the morning post), then soonest.
  const evening = (p: Pick) => Number(kind === 'today' && isEvening(p.at));
  candidates.sort(
    (a, b) =>
      Number(b.event.featured ?? false) - Number(a.event.featured ?? false) ||
      Number(b.event.priceGel !== null) - Number(a.event.priceGel !== null) ||
      evening(b) - evening(a) ||
      a.at.getTime() - b.at.getTime(),
  );
  const perCategory = new Map<string, number>();
  const perDay = new Map<string, number>();
  const perHour = new Set<string>();
  let films = 0;
  const chosen: Pick[] = [];
  // Today first takes one evening event per starting hour, so the list spans the evening instead of
  // filling up by 19:00; a second pass fills what is left, evening first, without that limit.
  const passes = kind === 'today' ? [true, false] : [false];
  for (const spread of passes) {
    for (const c of candidates) {
      if (chosen.length >= MAX_PICKS[kind]) break;
      if (chosen.includes(c)) continue;
      const hour = `${dayKey(c.at)}|${wall(c.at).getUTCHours()}`;
      if (spread && (!isEvening(c.at) || perHour.has(hour))) continue;
      const category = c.event.categories[0] ?? 'other';
      if (category === 'film' && films >= MAX_FILMS) continue;
      if ((perCategory.get(category) ?? 0) >= (CATEGORY_CAPS[category] ?? MAX_PER_CATEGORY)) continue;
      const day = dayKey(c.at);
      if (kind === 'weekend' && (perDay.get(day) ?? 0) >= MAX_PER_DAY) continue;
      perCategory.set(category, (perCategory.get(category) ?? 0) + 1);
      perDay.set(day, (perDay.get(day) ?? 0) + 1);
      perHour.add(hour);
      if (category === 'film') films++;
      chosen.push(c);
    }
  }
  return chosen.sort((a, b) => a.at.getTime() - b.at.getTime());
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tbilisi', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dayShort = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tbilisi', weekday: 'short', day: 'numeric', month: 'short' });
const dayLong = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tbilisi', weekday: 'long', day: 'numeric', month: 'long' });

const price = (p: number | null) => (p === null ? '' : p === 0 ? ' · free' : ` · from ₾${p}`);

/** Marks a link as coming from the channel, because Telegram's apps often send no referrer. */
function tagged(link: string): string {
  const url = new URL(link);
  url.searchParams.set('utm_source', 'telegram');
  return url.href;
}

function line({ event, at }: Pick): string {
  return `${time.format(at)} · <a href="${esc(tagged(event.url))}">${esc(event.title)}</a> — ${esc(event.venue)}${price(event.priceGel)}`;
}

/** The message as Telegram HTML, or null when there is nothing worth posting. Stays under Telegram's 4096 characters. */
export function formatDigest(kind: DigestKind, picks: Pick[], now: Date, siteUrl: string): string | null {
  if (picks.length === 0) return null;
  const head = kind === 'today' ? `<b>Today in Tbilisi · ${dayShort.format(now)}</b>` : '<b>This weekend in Tbilisi</b>';
  const foot = `\nAll events, and search in plain words (“jazz this weekend”): <a href="${esc(tagged(siteUrl))}">${esc(siteUrl.replace(/^https?:\/\//, ''))}</a>`;
  const build = (list: Pick[]) => {
    const body: string[] = [];
    let day = '';
    for (const p of list) {
      if (kind === 'weekend') {
        // A late-night session belongs to the evening it started.
        const d = dayLong.format(new Date(p.at.getTime() - DAY_ENDS_AT * HOUR));
        if (d !== day) body.push(`${body.length ? '\n' : ''}<b>${d}</b>`);
        day = d;
      }
      body.push(line(p));
    }
    return [head, '', ...body, foot].join('\n');
  };
  let list = picks;
  let text = build(list);
  while (text.length > 4000 && list.length > 1) {
    list = list.slice(0, -1);
    text = build(list);
  }
  return text;
}
