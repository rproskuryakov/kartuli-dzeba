/**
 * Categories for events whose source gives none: those of the nearest event that has some, by the
 * cosine similarity of the embeddings the build makes for search. A guess, made at build time.
 */
import type { TbilisiEvent } from '../data/events.ts';
import { similarities, type VectorIndex } from './embed.ts';

/**
 * The events, with each uncategorised one given the categories of its closest categorised one.
 * Only categories that came from a source are copied, never guessed ones. An event without a
 * vector stays as it is.
 */
export function fillCategories(index: VectorIndex, events: TbilisiEvent[]): TbilisiEvent[] {
  const labelled = new Map(events.filter((e) => e.categories.length > 0).map((e) => [e.id, e.categories]));
  const rows = new Map(index.ids.map((id, row) => [id, row]));
  return events.map((event) => {
    const row = rows.get(event.id);
    if (event.categories.length > 0 || row === undefined) return event;
    const vector = index.data.subarray(row * index.dims, (row + 1) * index.dims);
    let best: { id: string; score: number } | undefined;
    for (const near of similarities(index, vector)) {
      if (labelled.has(near.id) && (!best || near.score > best.score)) best = near;
    }
    return best ? { ...event, categories: [...labelled.get(best.id)!] } : event;
  });
}
