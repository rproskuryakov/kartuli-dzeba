/**
 * Turns the Worker's similarity list into part of a query, so `searchEvents` can rank by meaning.
 * The settings here were measured with `scripts/eval-semantic.ts`.
 */
import type { ParsedQuery } from './search.ts';

/**
 * Events this far below the closest one still count as matching. Judged results stayed mostly
 * relevant down to about here and turned to noise below it.
 */
export const SIMILARITY_WINDOW = 0.06;

/** The `similar` field of a search response, or an empty list if it isn't one. */
export function parseSimilar(value: unknown): [string, number][] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (x): x is [string, number] => Array.isArray(x) && typeof x[0] === 'string' && typeof x[1] === 'number',
  );
}

/**
 * `parsed` (Gemini's reading, or the rules') ranked by similarity too, when the phrase has words
 * that say what is wanted: `words` is the rule-based reading, and if neither it nor `parsed` has any
 * left over, the phrase was all filters ("theatre in January") and stays as it is.
 *
 * With similarity the guessed category no longer filters: many events have none, and the model
 * guesses one for most moods. A category clicked in the panel still filters.
 *
 * `has` says which events can be shown; the cutoff is measured from the closest of those, before
 * any filter, so choosing a filter only ever narrows the list.
 */
export function withSimilar(
  parsed: ParsedQuery,
  words: ParsedQuery,
  similar: [string, number][],
  has: (id: string) => boolean,
): ParsedQuery {
  if (!parsed.terms.length && !words.terms.length) return parsed;
  const scores = new Map<string, number>();
  let best = -Infinity;
  for (const [id, score] of similar) {
    if (!has(id)) continue;
    scores.set(id, score);
    if (score > best) best = score;
  }
  if (!scores.size) return parsed;
  return {
    ...parsed,
    categories: [],
    chips: parsed.chips.filter((c) => c.kind !== 'category'),
    similar: { scores, floor: best - SIMILARITY_WINDOW },
  };
}
