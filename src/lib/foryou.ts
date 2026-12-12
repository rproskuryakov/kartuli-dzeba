/**
 * "Picked for you": events close to the ones this visitor opened, from the similar ids the build
 * worked out. The history stays in the browser (`localStorage`); nothing is sent anywhere.
 */
import type { TbilisiEvent } from '../data/events.ts';
import { upcoming } from './similar.ts';

/** An opened event. Its neighbours are kept too: the event itself leaves the feed once it is over. */
export interface Opened {
  id: string;
  near: string[];
}

export const HISTORY_KEY = 'kartuli-dzeba:opened';
const HISTORY = 20;
export const PICKS = 6;
/** Fewer than this is not worth a row. */
export const MIN_PICKS = 3;
/** Each step back in the history counts this much less. */
const FADE = 0.85;
const PER_VENUE = 2;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Reading `localStorage` itself throws where it is blocked, hence a function. */
const storage = () => globalThis.localStorage;

/** Newest first. Empty if nothing is stored, or it is damaged or blocked. */
export function readHistory(store: () => Store = storage): Opened[] {
  try {
    const stored: unknown = JSON.parse(store().getItem(HISTORY_KEY) ?? '[]');
    if (!Array.isArray(stored)) return [];
    return stored.filter((o): o is Opened => typeof o?.id === 'string' && Array.isArray(o.near));
  } catch {
    return [];
  }
}

export function remember(id: string, near: string[] = [], store: () => Store = storage): void {
  try {
    const next = [{ id, near }, ...readHistory(store).filter((o) => o.id !== id)].slice(0, HISTORY);
    store().setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Full or blocked: there are just no picks.
  }
}

export function forget(store: () => Store = storage): void {
  try {
    store().removeItem(HISTORY_KEY);
  } catch {
    // Blocked: there was nothing stored.
  }
}

/**
 * The events to suggest, best first. An event scores for each opened event it is similar to, more
 * for a recent one and for a closer place in its list. Events already opened, over or sold out are
 * left out, and so is a title already picked; one venue gets at most two places.
 */
export function pickForYou(
  history: Opened[],
  byId: ReadonlyMap<string, TbilisiEvent>,
  similar: (id: string) => string[] | undefined,
  now: Date,
  limit = PICKS,
): TbilisiEvent[] {
  const seen = new Set(history.map((o) => o.id));
  const score = new Map<string, number>();
  history.forEach((opened, age) => {
    (similar(opened.id) ?? opened.near).forEach((id, place) => {
      if (!seen.has(id)) score.set(id, (score.get(id) ?? 0) + FADE ** age / (1 + place / 4));
    });
  });

  const title = (e: TbilisiEvent) => e.title.toLowerCase().trim();
  const titles = new Set(history.flatMap((o) => byId.get(o.id) ?? []).map(title));
  const venues = new Map<string, number>();
  const out: TbilisiEvent[] = [];
  for (const [id] of [...score].sort((a, b) => b[1] - a[1])) {
    if (out.length === limit) break;
    const found = byId.get(id);
    const event = found && !found.soldOut ? upcoming(found, now) : null;
    if (!event || titles.has(title(event))) continue;
    const venue = event.venue.toLowerCase().trim();
    if ((venues.get(venue) ?? 0) >= PER_VENUE) continue;
    titles.add(title(event));
    venues.set(venue, (venues.get(venue) ?? 0) + 1);
    out.push(event);
  }
  return out;
}
