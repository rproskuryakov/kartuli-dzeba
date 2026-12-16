/**
 * The state behind the filter panel, the chips above the list and the search box. Typing a phrase
 * fills it in (`fromParsed`), clicking an option changes it (`toggle`), and either way the events
 * come from `searchEvents` through `toQuery`, so there is one search for both.
 */
import type { Category, District, TbilisiEvent } from '../data/events.ts';
import { districtLabel, dtf, t } from './i18n.ts';
import { dayHeading, dayKey, TIME_BANDS, bandOf, type TimeBand } from './days.ts';
import { resolveWhen, searchEvents, searchRelaxed, tbilisiParts, type ChipKind, type ParsedQuery, type WhenSpec } from './search.ts';

/** `auto` is today when something is on today, else any date. */
export type WhenKey = 'auto' | 'today' | 'tomorrow' | 'weekend' | 'any' | 'custom';
export type PriceKey = 'free' | 'u30';

/** "Under ₾30" means 29 and below. */
export const U30 = 29.99;

export interface Filters {
  when: WhenKey;
  /** For `custom`: a date or range that came from the typed text or the date picker. */
  range?: { from: Date; to: Date };
  whenLabel?: string;
  time: TimeBand | 'custom' | null;
  hours?: [number, number];
  timeLabel?: string;
  price: PriceKey | 'custom' | null;
  maxPrice?: number;
  priceLabel?: string;
  categories: Category[];
  districts: District[];
  terms: ParsedQuery['terms'];
  /** The free-text words, for their chip. */
  text: string;
  /** From a semantic search of those words; goes away with them. */
  similar?: ParsedQuery['similar'];
}

export function emptyFilters(): Filters {
  return { when: 'auto', time: null, price: null, categories: [], districts: [], terms: [], text: '' };
}

const SPECS: Record<'today' | 'tomorrow' | 'weekend', WhenSpec> = {
  today: { kind: 'today' },
  tomorrow: { kind: 'tomorrow' },
  weekend: { kind: 'this_weekend' },
};

const hh = (h: number) => `${String(Math.floor(h) % 24).padStart(2, '0')}:00`;

/** Reads a parsed phrase into filters. Anything that is not one of the panel's options stays as a custom value. */
export function fromParsed(p: ParsedQuery, now: Date): Filters {
  const f = emptyFilters();
  // Typed words search every date; only the untouched page starts at today.
  if (p.raw.trim()) f.when = 'any';
  const chip = (kind: string) => p.chips.find((c) => c.kind === kind)?.label;
  if (p.range) {
    const key = (Object.keys(SPECS) as (keyof typeof SPECS)[]).find((k) => {
      const r = resolveWhen(SPECS[k], now).range;
      return r.from.getTime() === p.range!.from.getTime() && r.to.getTime() === p.range!.to.getTime();
    });
    if (key) f.when = key;
    else {
      f.when = 'custom';
      f.range = p.range;
      f.whenLabel = chip('when') ?? t('chip.dates');
    }
  }
  if (p.hours) {
    const band = (Object.keys(TIME_BANDS) as TimeBand[]).find(
      (b) => TIME_BANDS[b].hours[0] === p.hours![0] && TIME_BANDS[b].hours[1] === p.hours![1],
    );
    if (band) f.time = band;
    else {
      f.time = 'custom';
      f.hours = p.hours;
      f.timeLabel = chip('time') ?? t('time.from', { clock: hh(p.hours[0]) });
    }
  }
  if (p.maxPrice !== undefined) {
    if (p.maxPrice === 0) f.price = 'free';
    else {
      f.price = 'custom';
      f.maxPrice = p.maxPrice;
      f.priceLabel = chip('price') ?? t('price.upTo', { n: p.maxPrice });
    }
  }
  f.categories = [...p.categories];
  f.districts = [...p.districts];
  f.terms = p.terms;
  f.text = p.terms.map((t) => t.word).join(' ');
  if (p.similar) {
    f.similar = p.similar;
    // Gemini may read a whole mood as filters only; the chip then shows what was typed.
    f.text ||= p.raw.trim();
  }
  return f;
}

/** The search query for these filters. `auto` counts as any date; resolve it first with `resolveAuto`. */
export function toQuery(f: Filters, now: Date): ParsedQuery {
  const q: ParsedQuery = { raw: f.text, categories: f.categories, districts: f.districts, terms: f.terms, chips: [] };
  if (f.similar) q.similar = f.similar;
  if (f.when === 'custom') q.range = f.range;
  else if (f.when === 'today' || f.when === 'tomorrow' || f.when === 'weekend') q.range = resolveWhen(SPECS[f.when], now).range;
  if (f.time === 'custom') q.hours = f.hours;
  else if (f.time) q.hours = TIME_BANDS[f.time].hours;
  if (f.price === 'free') q.maxPrice = 0;
  else if (f.price === 'u30') q.maxPrice = U30;
  else if (f.price === 'custom') q.maxPrice = f.maxPrice;
  return q;
}

export function run(events: TbilisiEvent[], f: Filters, now: Date) {
  return searchEvents(events, toQuery(f, now), now);
}

/** Like `run`, but when nothing matches it drops filters until something does; `dropped` names them. */
export function runRelaxed(events: TbilisiEvent[], f: Filters, now: Date) {
  return searchRelaxed(events, toQuery(f, now), now);
}

/** The panel group that a dropped filter kind belongs to. */
export const GROUP_OF_KIND: Record<ChipKind, Group> = {
  when: 'when',
  time: 'time',
  price: 'price',
  category: 'cat',
  district: 'district',
  term: 'text',
};

/** From this hour (Tbilisi) until the day ends at 05:00, a day with little left gives way to the next. */
const LATE_HOUR = 22;
/** "Little left": fewer timed events than this still to start. */
const FEW_LEFT = 5;
/** An event that began this recently can still be joined. */
const JUST_STARTED = 3_600_000;

/** Is it late, with next to nothing timed left to go to? All-day events and runs don't count. */
function almostOver(todays: TbilisiEvent[], now: Date): boolean {
  const { hour } = tbilisiParts(now);
  if (hour >= 5 && hour < LATE_HOUR) return false;
  const { from, to } = resolveWhen(SPECS.today, now).range!;
  const earliest = Math.max(from.getTime(), now.getTime() - JUST_STARTED);
  const toCome = (s: string) => Date.parse(s) >= earliest && Date.parse(s) < to.getTime();
  return todays.filter((e) => !isOngoing(e) && [e.start, ...(e.moreStarts ?? [])].some(toCome)).length < FEW_LEFT;
}

/**
 * `auto` becomes today if anything is on today under the other filters, and tomorrow once today is
 * almost over; with neither, any date.
 */
export function resolveAuto(events: TbilisiEvent[], f: Filters, now: Date): Filters {
  if (f.when !== 'auto') return f;
  const today: Filters = { ...f, when: 'today' };
  const todays = run(events, today, now).results.map((r) => r.event);
  if (almostOver(todays, now)) {
    const tomorrow: Filters = { ...f, when: 'tomorrow' };
    if (run(events, tomorrow, now).results.length > 0) return tomorrow;
  }
  return todays.length > 0 ? today : { ...f, when: 'any' };
}

export type Group = 'when' | 'time' | 'price' | 'cat' | 'district' | 'text';

/** Sets or flips one option. `when` is a choice of one; time and price flip off when clicked again; category and district add up. */
export function toggle(f: Filters, group: Exclude<Group, 'text'>, value: string): Filters {
  const next: Filters = { ...f, categories: [...f.categories], districts: [...f.districts] };
  switch (group) {
    case 'when':
      next.when = value as WhenKey;
      next.range = undefined;
      break;
    case 'time':
      next.time = f.time === value ? null : (value as TimeBand);
      next.hours = undefined;
      break;
    case 'price':
      next.price = f.price === value ? null : (value as PriceKey);
      next.maxPrice = undefined;
      break;
    case 'cat': {
      const i = next.categories.indexOf(value as Category);
      if (i >= 0) next.categories.splice(i, 1);
      else next.categories.push(value as Category);
      break;
    }
    case 'district': {
      const i = next.districts.indexOf(value as District);
      if (i >= 0) next.districts.splice(i, 1);
      else next.districts.push(value as District);
      break;
    }
  }
  return next;
}

/** A date picked in the panel, as "2026-12-24". */
export function withDate(f: Filters, iso: string, now: Date): Filters {
  const [, m, d] = iso.split('-').map(Number);
  const r = resolveWhen({ kind: 'date', month: m! - 1, day: d! }, now);
  return { ...f, when: 'custom', range: r.range, whenLabel: r.label };
}

/** How many events an option would show with every other filter kept. */
export function facetCount(events: TbilisiEvent[], f: Filters, group: Exclude<Group, 'text'>, value: string, now: Date): number {
  let probe: Filters;
  if (group === 'cat') probe = { ...f, categories: [value as Category] };
  else if (group === 'district') probe = { ...f, districts: [value as District] };
  else if (group === 'time') probe = { ...f, time: value as TimeBand, hours: undefined };
  else if (group === 'price') probe = { ...f, price: value as PriceKey, maxPrice: undefined };
  else probe = { ...f, when: value as WhenKey, range: undefined };
  return run(events, probe, now).results.length;
}

export interface FilterChip {
  group: Group;
  value: string;
  label: string;
}


/** What the chips above the list show. `f.when` must already be resolved. */
export function chipsOf(f: Filters, labels: { cat: (c: Category) => string }): FilterChip[] {
  const out: FilterChip[] = [];
  if (f.when === 'custom') out.push({ group: 'when', value: 'custom', label: f.whenLabel ?? t('chip.dates') });
  else if (f.when !== 'any' && f.when !== 'auto') out.push({ group: 'when', value: f.when, label: t(`when.${f.when}`) });
  if (f.time === 'custom') out.push({ group: 'time', value: 'custom', label: f.timeLabel ?? t('chip.time') });
  else if (f.time) out.push({ group: 'time', value: f.time, label: TIME_BANDS[f.time].label });
  if (f.price === 'custom') out.push({ group: 'price', value: 'custom', label: f.priceLabel ?? t('chip.price') });
  else if (f.price) out.push({ group: 'price', value: f.price, label: f.price === 'free' ? t('price.free') : t('price.u30') });
  for (const c of f.categories) out.push({ group: 'cat', value: c, label: labels.cat(c) });
  for (const d of f.districts) out.push({ group: 'district', value: d, label: districtLabel(d) });
  if (f.text) out.push({ group: 'text', value: f.text, label: `“${f.text}”` });
  return out;
}

/** The filters without the one a chip stands for. `when` goes to any date, not back to today. */
export function dropChip(f: Filters, chip: FilterChip): Filters {
  const next: Filters = { ...f, categories: [...f.categories], districts: [...f.districts] };
  switch (chip.group) {
    case 'when':
      next.when = 'any';
      next.range = undefined;
      break;
    case 'time':
      next.time = null;
      next.hours = undefined;
      break;
    case 'price':
      next.price = null;
      next.maxPrice = undefined;
      break;
    case 'cat':
      next.categories = next.categories.filter((c) => c !== chip.value);
      break;
    case 'district':
      next.districts = next.districts.filter((d) => d !== chip.value);
      break;
    case 'text':
      next.terms = [];
      next.text = '';
      delete next.similar;
      break;
  }
  return next;
}

export function activeCount(f: Filters): number {
  return (f.when !== 'auto' && f.when !== 'any' ? 1 : 0) + (f.time ? 1 : 0) + (f.price ? 1 : 0) + f.categories.length + f.districts.length;
}

export interface Section {
  key: string;
  label: string;
  ids: string[];
  /** All events in the section, also those past the "show more" limit. */
  total: number;
  /** All-day events and runs over several days; the page can fold these away. */
  ongoing: boolean;
}

/** An event with no time of day worth listing it by: dates only, or running over several days. */
export function isOngoing(e: Pick<TbilisiEvent, 'start' | 'end' | 'allDay'>): boolean {
  return Boolean(e.allDay) || (e.end !== undefined && Date.parse(e.end) - Date.parse(e.start) > 86_400_000);
}

const BAND_ORDER = ['day', 'evening', 'late', 'all'] as const;

/**
 * Sections for a list in date order: one per day and part of the day, then one per day for all-day
 * and ongoing events, after the timed ones. A run that began before the first day shown (`from`, the
 * chosen date; today otherwise) belongs to that day, so it never sits above that day's events. The day
 * is named only when the list spans several, as in "Sat 13 Dec · Evening · from 18:00".
 */
export function sectionsOf(events: TbilisiEvent[], now: Date, from: Date = now): Section[] {
  // A day runs until 05:00, so "today" is read the same way as an event's start.
  const today = dayKey(now);
  const first = Math.max(dayKey(from), today);
  const found = new Map<string, { day: number; band: (typeof BAND_ORDER)[number]; start: Date; events: string[] }>();
  for (const e of events) {
    const start = new Date(e.start);
    const band = isOngoing(e) ? 'all' : bandOf(start);
    const day = Math.max(dayKey(start), band === 'all' ? first : today);
    const key = `${day}|${band}`;
    let s = found.get(key);
    // Noon in Tbilisi on the section's day, which for a run may be later than its own start.
    if (!s) found.set(key, (s = { day, band, start: new Date(day + 8 * 3_600_000), events: [] }));
    s.events.push(e.id);
  }
  const multiDay = new Set([...found.values()].map((s) => s.day)).size > 1;
  return [...found]
    .sort(([, a], [, b]) => a.day - b.day || BAND_ORDER.indexOf(a.band) - BAND_ORDER.indexOf(b.band))
    .map(([key, s]) => {
      const band = s.band === 'all' ? t('list.ongoing') : TIME_BANDS[s.band].heading;
      const label = multiDay ? `${dayHeading(s.start, now)} · ${band}` : band;
      return { key, label, ids: s.events, total: s.events.length, ongoing: s.band === 'all' };
    });
}

// ---------------------------------------------------------------------------
// The URL: the typed text goes in `q`; filters changed by clicking go in their own parameters.

const dayText = () => dtf({ weekday: 'short', day: 'numeric', month: 'short' });

/** "Fri 12 Dec", or "Sat 12 Dec – Sun 13 Dec" for a longer range. */
export function rangeText(range: { from: Date; to: Date }): string {
  const last = new Date(range.to.getTime() - 5 * 3_600_000 - 1);
  const a = dayText().format(range.from);
  const b = dayText().format(last);
  return a === b ? a : `${a} – ${b}`;
}

export function toParams(f: Filters): Record<string, string> {
  const p: Record<string, string> = {};
  if (f.when === 'custom' && f.range) p.when = `r:${f.range.from.getTime()}-${f.range.to.getTime()}`;
  else if (f.when !== 'auto') p.when = f.when;
  if (f.time === 'custom' && f.hours) p.time = `h:${f.hours[0]}-${f.hours[1]}`;
  else if (f.time) p.time = f.time;
  if (f.price === 'custom' && f.maxPrice !== undefined) p.price = `p:${f.maxPrice}`;
  else if (f.price) p.price = f.price;
  if (f.categories.length) p.cat = f.categories.join(',');
  if (f.districts.length) p.district = f.districts.join(',');
  return p;
}

const WHEN_KEYS = ['today', 'tomorrow', 'weekend', 'any'];

/** Filters from URL parameters on top of `base` (the text's reading). Unusable values are ignored. */
export function applyParams(base: Filters, p: URLSearchParams): Filters {
  const f: Filters = { ...emptyFilters(), when: base.when, terms: base.terms, text: base.text };
  if (base.similar) f.similar = base.similar;
  const when = p.get('when') ?? '';
  if (WHEN_KEYS.includes(when)) f.when = when as WhenKey;
  else if (/^r:\d+-\d+$/.test(when)) {
    const [from, to] = when.slice(2).split('-').map(Number);
    f.when = 'custom';
    f.range = { from: new Date(from!), to: new Date(to!) };
    f.whenLabel = rangeText(f.range);
  }
  const time = p.get('time') ?? '';
  if (time in TIME_BANDS) f.time = time as TimeBand;
  else if (/^h:\d+(\.\d+)?-\d+(\.\d+)?$/.test(time)) {
    const [a, b] = time.slice(2).split('-').map(Number);
    f.time = 'custom';
    f.hours = [a!, b!];
    f.timeLabel = t('time.from', { clock: hh(a!) });
  }
  const price = p.get('price') ?? '';
  if (price === 'free' || price === 'u30') f.price = price;
  else if (/^p:\d+(\.\d+)?$/.test(price)) {
    f.price = 'custom';
    f.maxPrice = Number(price.slice(2));
    f.priceLabel = t('price.upTo', { n: f.maxPrice });
  }
  f.categories = (p.get('cat') ?? '').split(',').filter(Boolean) as Category[];
  f.districts = (p.get('district') ?? '').split(',').filter(Boolean) as District[];
  return f;
}
