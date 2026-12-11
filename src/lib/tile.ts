/**
 * The stand-in for an event with no picture: a tile in its category's colour with the category's
 * icon and the title's first letter. Pure data and helpers (plain erasable TypeScript, tested); the
 * markup is `src/components/PosterTile.astro`.
 */

/** Which of the six gradients (`--g1`…`--g6` in global.css) each category uses, so a kind of event always looks the same. */
export const CATEGORY_TINT: Record<string, number> = {
  music: 1,
  drinks: 1,
  film: 2,
  talks: 2,
  lecture: 2,
  tour: 5,
  art: 3,
  food: 3,
  market: 3,
  nightlife: 4,
  outdoors: 5,
  family: 5,
  theatre: 6,
  comedy: 6,
};

/** Stroke paths on a 24 × 24 grid, one icon per category. */
export const CATEGORY_ICON: Record<string, string> = {
  music: 'M9 18V6l10-2v12M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM19 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  theatre: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01',
  film: 'M4 7h16v13H4zM4 11h16M8 7l2 4M14 7l2 4',
  art: 'M4 4h16v16H4zM4 16l5-5 4 4 3-3 4 4M15 8h.01',
  nightlife: 'M20 14A8 8 0 0 1 10 4a8 8 0 1 0 10 10z',
  drinks: 'M7 3h10l-1 8a4 4 0 0 1-8 0zM12 15v6M8 21h8',
  food: 'M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M17 3c-2 2-2 6 0 8v10',
  market: 'M5 8h14l-1 12H6zM9 8a3 3 0 0 1 6 0',
  outdoors: 'M3 20l6-10 4 6 3-4 5 8z',
  family: 'M12 21s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 11c0 5.5-7 10-7 10z',
  comedy: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v4',
  talks: 'M4 5h16v11H9l-5 4z',
  lecture: 'M3 5h18v11H3zM8 20h8M12 16v4M7 9h10M7 12h6',
  tour: 'M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
};

const hash = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0);

/** 1 to 6. The first category that has a colour decides; events with none get one from their id. */
export function tintFor(categories: string[], id: string): number {
  for (const c of categories) {
    const tint = CATEGORY_TINT[c];
    if (tint) return tint;
  }
  return (hash(id) % 6) + 1;
}

/** The first category with an icon, if any. */
export function iconFor(categories: string[]): string | undefined {
  for (const c of categories) if (CATEGORY_ICON[c]) return CATEGORY_ICON[c];
  return undefined;
}

/** The title's first letter or digit, upper-cased (not Georgian), skipping emoji and punctuation; empty when there is none. */
export function initialOf(title: string): string {
  const m = title.match(/[\p{L}\p{N}]/u);
  if (!m) return '';
  // Georgian has an all-capitals form that nobody writes by hand; leave its letters as they are.
  return /\p{Script=Georgian}/u.test(m[0]) ? m[0] : m[0].toLocaleUpperCase('en');
}
