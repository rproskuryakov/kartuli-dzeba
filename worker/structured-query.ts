/**
 * The structured query that Gemini fills in from a search phrase, and its conversion into the
 * same `ParsedQuery` the rule-based parser produces, so `searchEvents` runs on either.
 *
 * The model only names things ("this_weekend", "Vake"); this module resolves dates and drops
 * anything outside our vocabularies, so a wrong or hostile answer can't do more than return
 * fewer results.
 */
import { CATEGORIES, DISTRICTS, type Category, type District } from '../src/data/events.ts';
import {
  normalize,
  resolveWhen,
  TIME_OF_DAY,
  type Chip,
  type ParsedQuery,
  type WhenSpec,
} from '../src/lib/search.ts';

export const WHEN_VALUES = [
  'none',
  'today',
  'tonight',
  'tomorrow',
  'this_weekend',
  'this_week',
  'next_week',
  'weekday',
  'date',
  'month',
] as const;

export const TIME_VALUES = ['none', ...(Object.keys(TIME_OF_DAY) as (keyof typeof TIME_OF_DAY)[])] as const;

export const CATEGORY_VALUES = Object.keys(CATEGORIES) as Category[];
export const DISTRICT_VALUES = [...DISTRICTS];

/** What the model returns. `weekday` counts from 0 = Sunday; `month` from 1. */
export interface StructuredQuery {
  when: (typeof WHEN_VALUES)[number];
  weekday: number | null;
  month: number | null;
  day: number | null;
  timeOfDay: (typeof TIME_VALUES)[number];
  /** Upper price limit in lari; 0 for free; null for no limit. */
  maxPrice: number | null;
  districts: string[];
  categories: string[];
  terms: { word: string; synonyms: string[]; related: string[] }[];
}

/** The response schema sent to Gemini (its OpenAPI subset: upper-case type names). */
export const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    when: { type: 'STRING', enum: [...WHEN_VALUES] },
    weekday: { type: 'INTEGER', nullable: true },
    month: { type: 'INTEGER', nullable: true },
    day: { type: 'INTEGER', nullable: true },
    timeOfDay: { type: 'STRING', enum: [...TIME_VALUES] },
    maxPrice: { type: 'NUMBER', nullable: true },
    districts: { type: 'ARRAY', items: { type: 'STRING', enum: DISTRICT_VALUES } },
    categories: { type: 'ARRAY', items: { type: 'STRING', enum: CATEGORY_VALUES } },
    terms: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          word: { type: 'STRING' },
          synonyms: { type: 'ARRAY', items: { type: 'STRING' } },
          related: { type: 'ARRAY', items: { type: 'STRING' } },
        },
        required: ['word', 'synonyms', 'related'],
      },
    },
  },
  required: ['when', 'weekday', 'month', 'day', 'timeOfDay', 'maxPrice', 'districts', 'categories', 'terms'],
} as const;

const MAX_TERMS = 6;
const MAX_SYNONYMS = 8;
const MAX_RELATED = 6;
const MAX_WORD = 40;

function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

function strings(x: unknown): string[] {
  return Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string') : [];
}

function integer(x: unknown, min: number, max: number): number | null {
  return typeof x === 'number' && Number.isInteger(x) && x >= min && x <= max ? x : null;
}

/**
 * A price limit above this is no limit at all (the dearest crawled ticket is about ₾2300), and
 * a made-up huge one would hide every event whose price is unknown, so it is dropped to null.
 */
export const MAX_PLAUSIBLE_PRICE = 5000;

/** Checks the model's JSON and clamps it to what we accept. Returns null if it is unusable. */
export function parseStructuredQuery(json: unknown): StructuredQuery | null {
  if (!isObject(json)) return null;
  const when = (WHEN_VALUES as readonly unknown[]).includes(json.when) ? (json.when as StructuredQuery['when']) : null;
  if (when === null) return null;
  const timeOfDay = (TIME_VALUES as readonly unknown[]).includes(json.timeOfDay)
    ? (json.timeOfDay as StructuredQuery['timeOfDay'])
    : 'none';
  const terms: StructuredQuery['terms'] = [];
  for (const t of Array.isArray(json.terms) ? json.terms : []) {
    if (!isObject(t) || typeof t.word !== 'string') continue;
    const word = t.word.trim().slice(0, MAX_WORD);
    if (!word) continue;
    const synonyms = strings(t.synonyms)
      .map((s) => s.trim().slice(0, MAX_WORD))
      .filter(Boolean)
      .slice(0, MAX_SYNONYMS);
    const known = new Set([word, ...synonyms].map(normalize));
    // Related words are single words: a phrase would match on its first word alone, which is too loose.
    const related = strings(t.related)
      .map((s) => s.trim().slice(0, MAX_WORD))
      .filter((s) => s && !/\s/.test(s) && !known.has(normalize(s)))
      .slice(0, MAX_RELATED);
    terms.push({ word, synonyms, related });
    if (terms.length === MAX_TERMS) break;
  }
  return {
    when,
    weekday: integer(json.weekday, 0, 6),
    month: integer(json.month, 1, 12),
    day: integer(json.day, 1, 31),
    timeOfDay,
    maxPrice: typeof json.maxPrice === 'number' && json.maxPrice >= 0 && json.maxPrice <= MAX_PLAUSIBLE_PRICE ? json.maxPrice : null,
    districts: strings(json.districts).filter((d): d is District => (DISTRICT_VALUES as string[]).includes(d)),
    categories: strings(json.categories).filter((c): c is Category => CATEGORY_VALUES.includes(c as Category)),
    terms,
  };
}

function whenSpec(q: StructuredQuery): WhenSpec | null {
  switch (q.when) {
    case 'none':
      return null;
    case 'weekday':
      return q.weekday === null ? null : { kind: 'weekday', weekday: q.weekday };
    case 'date': {
      if (q.month === null || q.day === null) return null;
      // Reject impossible dates such as 31 February instead of rolling them into March.
      const probe = new Date(Date.UTC(2028, q.month - 1, q.day)); // 2028 is a leap year
      return probe.getUTCMonth() === q.month - 1 ? { kind: 'date', month: q.month - 1, day: q.day } : null;
    }
    case 'month':
      return q.month === null ? null : { kind: 'month', month: q.month - 1 };
    default:
      return { kind: q.when };
  }
}

/**
 * Builds the `ParsedQuery` for a structured query. The chips have no spans, because the model
 * doesn't say where in the phrase each piece came from, so they can't be removed by editing it.
 */
export function toParsedQuery(raw: string, q: StructuredQuery, now: Date): ParsedQuery {
  const parsed: ParsedQuery = { raw, categories: [], districts: [], terms: [], chips: [] };
  const chip = (kind: Chip['kind'], label: string) => parsed.chips.push({ kind, label, spans: [] });

  const spec = whenSpec(q);
  if (spec) {
    const w = resolveWhen(spec, now);
    parsed.range = w.range;
    if (w.hours) parsed.hours = w.hours;
    chip('when', w.label);
  }
  if (q.timeOfDay !== 'none') {
    const t = TIME_OF_DAY[q.timeOfDay];
    parsed.hours = [...t.hours];
    chip('time', t.label);
  }
  if (q.maxPrice !== null) {
    parsed.maxPrice = q.maxPrice;
    chip('price', q.maxPrice === 0 ? 'Free' : `Under ₾${q.maxPrice}`);
  }
  for (const d of new Set(q.districts)) {
    parsed.districts.push(d as District);
    chip('district', d);
  }
  for (const c of new Set(q.categories)) {
    parsed.categories.push(c as Category);
    chip('category', CATEGORIES[c as Category].label);
  }
  for (const t of q.terms) {
    const variants = [...new Set([t.word, ...t.synonyms].map(normalize))];
    const related = [...new Set(t.related.map(normalize))].filter((r) => !variants.includes(r));
    parsed.terms.push({ word: t.word, variants, ...(related.length ? { related } : {}) });
    chip('term', `“${t.word}”`);
  }
  return parsed;
}

/**
 * The structured query without the piece a chip stands for, so the site can drop a filter Gemini
 * chose without asking Gemini again. Chips are matched by kind and label, as `toParsedQuery`
 * makes them.
 */
export function removeFromStructured(q: StructuredQuery, chip: Pick<Chip, 'kind' | 'label'>): StructuredQuery {
  switch (chip.kind) {
    case 'when':
      return { ...q, when: 'none' };
    case 'time':
      return { ...q, timeOfDay: 'none' };
    case 'price':
      return { ...q, maxPrice: null };
    case 'district':
      return { ...q, districts: q.districts.filter((d) => d !== chip.label) };
    case 'category':
      return { ...q, categories: q.categories.filter((c) => CATEGORIES[c as Category].label !== chip.label) };
    case 'term':
      return { ...q, terms: q.terms.filter((t) => `“${t.word}”` !== chip.label) };
  }
}
