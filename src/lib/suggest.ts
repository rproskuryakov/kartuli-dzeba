/**
 * Suggestions for the search box. They finish the phrase being typed at the caret
 * ("jazz this we" → "this weekend", keeping "jazz"), using phrases the parser understands,
 * and they point at matching events.
 */
import type { TbilisiEvent } from '../data/events.ts';
import { t } from './i18n.ts';
import { parseQuery, type ChipKind, type SearchResult, type Span } from './search.ts';

/**
 * Phrases offered as completions. Each must be understood by `parseQuery` (a test checks this).
 * Kept short and curated: the parser knows many more aliases than are worth suggesting.
 */
export const SUGGESTED_PHRASES: readonly string[] = [
  // when
  'tonight', 'today', 'tomorrow', 'this weekend', 'this week', 'next week', 'in January',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  // time of day
  'morning', 'afternoon', 'evening', 'late night', 'after 9pm',
  // price
  'free', 'cheap', 'under 20 lari', 'under 50 lari',
  // where
  'in Old Tbilisi', 'in Sololaki', 'in Mtatsminda', 'in Vera', 'in Vake', 'in Saburtalo',
  'in Chugureti', 'in Didube', 'in Avlabari', 'in Samgori',
  // what
  'nightlife', 'music', 'concert', 'theatre', 'art', 'exhibition', 'wine', 'food', 'market',
  'outdoors', 'kids', 'family', 'film', 'comedy', 'stand-up', 'talks', 'lecture', 'walking tour',
  'techno', 'jazz', 'ballet', 'opera', 'circus', 'new year', 'polyphony', 'khinkali', 'chacha', 'vintage', 'english',
  // Georgian and Russian
  'დღეს', 'ხვალ', 'უფასო', 'ღვინო', 'თეატრი', 'კონცერტი', 'ვაკე', 'სოლოლაკი',
  'сегодня', 'завтра', 'выходные', 'бесплатно', 'вино', 'театр', 'концерт', 'джаз', 'балет',
];

const KIND_ORDER: ChipKind[] = ['when', 'time', 'price', 'district', 'category', 'term'];
const KIND_NAME = (kind: ChipKind): string => t(`kind.${kind}`);

export interface PhraseSuggestion {
  text: string;
  /** What the phrase will be understood as, e.g. "when: Sat 12 Dec – Sun 13 Dec". */
  hint: string;
  kind: ChipKind;
  /** The part of the query that accepting the suggestion replaces. */
  replace: Span;
  /** How much of `text` is already typed, for highlighting the rest. */
  typed: number;
}

interface Word {
  text: string;
  start: number;
  end: number;
}

/** Words ending at or before the caret, nearest last. Empty if the caret is not at a word end. */
function wordsBeforeCaret(raw: string, caret: number): Word[] {
  if (caret === 0 || /\s/.test(raw[caret - 1]!) || (caret < raw.length && !/\s/.test(raw[caret]!))) return [];
  const words: Word[] = [];
  for (const m of raw.slice(0, caret).matchAll(/\S+/g)) {
    words.push({ text: m[0], start: m.index, end: m.index + m[0].length });
  }
  return words;
}

export function suggestPhrases(raw: string, caret: number, now: Date, limit = 6): PhraseSuggestion[] {
  const words = wordsBeforeCaret(raw, caret);
  if (words.length === 0) return [];

  const found = new Map<string, PhraseSuggestion & { context: number }>();
  // Try the last three, two and one words as the start of a phrase: "late n" → "late night".
  for (let n = Math.min(3, words.length); n >= 1; n--) {
    const context = words.slice(-n);
    const typed = context.map((w) => w.text).join(' ').toLowerCase();
    if (n === 1 && typed.length < 2) continue;
    for (const text of SUGGESTED_PHRASES) {
      const lower = text.toLowerCase();
      if (lower === typed || !lower.startsWith(typed) || found.has(lower)) continue;
      const chip = parseQuery(text, now).chips[0];
      if (!chip) continue;
      found.set(lower, {
        text,
        hint: `${KIND_NAME(chip.kind)}: ${chip.label}`,
        kind: chip.kind,
        replace: [context[0]!.start, caret],
        typed: typed.length,
        context: n,
      });
    }
  }

  return [...found.values()]
    .sort(
      (a, b) =>
        b.context - a.context ||
        KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
        a.text.length - b.text.length,
    )
    .slice(0, limit)
    .map((s) => ({ text: s.text, hint: s.hint, kind: s.kind, replace: s.replace, typed: s.typed }));
}

/** Search results whose title has a word starting with the word at the caret. */
export function suggestEvents(raw: string, caret: number, results: SearchResult[], limit = 3): TbilisiEvent[] {
  const last = wordsBeforeCaret(raw, caret).at(-1)?.text.toLowerCase();
  if (!last || last.length < 2) return [];
  return results
    .map((r) => r.event)
    .filter((e) =>
      `${e.title} ${e.titleKa ?? ''}`
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .some((w) => w.startsWith(last)),
    )
    .slice(0, limit);
}

export interface PlaceSuggestion {
  venue: string;
  /** Upcoming events at the venue. */
  count: number;
  /** The typed words that accepting the suggestion replaces. */
  replace: Span;
}

/**
 * Venues whose name starts with what is typed at the caret ("fab" → "Fabrika"), most events first.
 * One typed word may start any word of the name; several typed words must start the name.
 */
export function suggestPlaces(raw: string, caret: number, events: TbilisiEvent[], limit = 2): PlaceSuggestion[] {
  const words = wordsBeforeCaret(raw, caret);
  if (words.length === 0) return [];
  const counts = new Map<string, number>();
  for (const e of events) if (e.venue) counts.set(e.venue, (counts.get(e.venue) ?? 0) + 1);

  for (let n = Math.min(3, words.length); n >= 1; n--) {
    const context = words.slice(-n);
    const typed = context.map((w) => w.text).join(' ').toLowerCase();
    if (typed.length < 2) continue;
    const found = [...counts]
      .filter(([venue]) => {
        const lower = venue.toLowerCase();
        if (lower === typed || raw.slice(0, caret).toLowerCase().endsWith(lower)) return false;
        return n === 1 ? lower.split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(typed)) : lower.startsWith(typed);
      })
      .sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)
      .slice(0, limit)
      .map(([venue, count]): PlaceSuggestion => ({ venue, count, replace: [context[0]!.start, caret] }));
    if (found.length) return found;
  }
  return [];
}

/** The query with a venue suggestion accepted, and where the caret should go. */
export function acceptPlace(raw: string, s: PlaceSuggestion): { value: string; caret: number } {
  return acceptPhrase(raw, { text: s.venue, replace: s.replace } as PhraseSuggestion);
}

/** The query with a suggestion accepted, and where the caret should go. */
export function acceptPhrase(raw: string, s: PhraseSuggestion): { value: string; caret: number } {
  const before = raw.slice(0, s.replace[0]) + s.text;
  const after = raw.slice(s.replace[1]);
  const spaced = after.startsWith(' ') ? after : ` ${after}`;
  return { value: before + spaced, caret: before.length + 1 };
}
