/** Paging for the "All events" list: at most 10 events on a page on phones, 30 on larger screens. */

export const MOBILE_PAGE_SIZE = 10;
export const DESKTOP_PAGE_SIZE = 30;

export function pageSizeFor(mobile: boolean): number {
  return mobile ? MOBILE_PAGE_SIZE : DESKTOP_PAGE_SIZE;
}

/** How many pages `total` items need. An empty list still has one (empty) page. */
export function pageCount(total: number, size: number): number {
  return Math.max(1, Math.ceil(total / size));
}

/** A page number from the URL or a click, forced into 1..pages. Anything unusable becomes 1. */
export function clampPage(page: number, pages: number): number {
  if (!Number.isFinite(page)) return 1;
  return Math.min(Math.max(Math.trunc(page), 1), pages);
}

/** The page that holds the item at zero-based `index`. */
export function pageOf(index: number, size: number): number {
  return Math.floor(index / size) + 1;
}

/** Zero-based `[start, end)` of the items on `page`, with `end` capped at `total`. */
export function pageRange(page: number, total: number, size: number): [number, number] {
  const start = (page - 1) * size;
  return [start, Math.min(start + size, total)];
}

/**
 * Page buttons to show: the first and last page and the ones next to the current page, with `null`
 * standing for a gap ("…"). Never skips a single page: that would be shorter written out.
 */
export function pageWindow(page: number, pages: number): (number | null)[] {
  const wanted = new Set([1, pages, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pages));
  const sorted = [...wanted].sort((a, b) => a - b);
  const out: (number | null)[] = [];
  for (const p of sorted) {
    const prev = out[out.length - 1];
    if (typeof prev === 'number' && p - prev === 2) out.push(prev + 1);
    else if (typeof prev === 'number' && p - prev > 2) out.push(null);
    out.push(p);
  }
  return out;
}
