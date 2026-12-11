/**
 * "Did you mean": when nothing matches, find the search words that no event text comes close to
 * and offer the nearest word that does occur in titles, venues and tags.
 */
import type { TbilisiEvent } from '../data/events.ts';
import { normalize } from './search.ts';

const vocabCache = new WeakMap<TbilisiEvent[], Map<string, number>>();

const wordsOf = (s: string): string[] => normalize(s).match(/[\p{L}\p{N}]+/gu) ?? [];

/** Every word of the events' titles, venues and tags, with how many events use it. */
function vocabulary(events: TbilisiEvent[]): Map<string, number> {
  let vocab = vocabCache.get(events);
  if (!vocab) {
    vocab = new Map();
    for (const e of events) {
      const seen = new Set(wordsOf(`${e.title} ${e.titleKa ?? ''} ${e.venue} ${e.tags.join(' ')}`));
      for (const w of seen) vocab.set(w, (vocab.get(w) ?? 0) + 1);
    }
    vocabCache.set(events, vocab);
  }
  return vocab;
}

/** Edit distance where swapping two neighbouring letters ("sawn" for "swan") costs one. */
function typoDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
    }
  }
  return d[a.length]![b.length]!;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The typed query with each unknown word swapped for its nearest known one, or null when every
 * word is known, some word has no near neighbour, or a word can't be found in the text to swap.
 */
export function didYouMean(events: TbilisiEvent[], raw: string, words: string[]): string | null {
  const vocab = vocabulary(events);
  let fixed = raw;
  let changed = false;
  for (const word of words) {
    if (word.length < 4) continue;
    // Known: an event text has it, or a word starting with it (the user is still typing).
    if ([...vocab.keys()].some((w) => w.startsWith(word))) continue;
    const allowed = word.length >= 6 ? 2 : 1;
    let best: { w: string; d: number; n: number } | undefined;
    for (const [w, n] of vocab) {
      if (w.length < 4 || Math.abs(w.length - word.length) > allowed) continue;
      const d = typoDistance(word, w);
      if (d > allowed) continue;
      if (!best || d < best.d || (d === best.d && n > best.n)) best = { w, d, n };
    }
    if (!best) return null;
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escape(word)}(?![\\p{L}\\p{N}])`, 'iu');
    if (!re.test(fixed)) return null;
    fixed = fixed.replace(re, best.w);
    changed = true;
  }
  return changed ? fixed : null;
}
