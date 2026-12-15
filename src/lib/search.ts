/**
 * "Intelligent" search for the events mockup, all on the client and without a model:
 * a plain-language query is turned into structured filters (when, time of day, price,
 * category, district) and the words left over are matched loosely against the
 * event text, with synonyms and typo tolerance. English, Georgian and Russian
 * keywords are understood.
 */
import { districtLabel, dtf, englishCategoryLabel, t } from './i18n.ts';
import { latinize } from './translit.ts';
import { CATEGORIES, DEFAULT_DURATION_MS, eventEnd, type Category, type District, type TbilisiEvent } from '../data/events.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Georgia is UTC+4 all year round. */
const TZ_OFFSET = 4 * HOUR;
/** A day's events run on past midnight: "Friday" covers Friday 00:00 to Saturday 05:00. */
const NIGHT_TAIL = 5 * HOUR;

export type Span = [start: number, end: number];
export type ChipKind = 'when' | 'time' | 'price' | 'category' | 'district' | 'term';

export interface Chip {
  kind: ChipKind;
  label: string;
  /** Where in the raw query the chip came from, so removing it can edit the query. */
  spans: Span[];
}

export interface ParsedQuery {
  raw: string;
  range?: { from: Date; to: Date };
  /** Start-hour window on a 0–29 scale, where 24–29 is after midnight. */
  hours?: [number, number];
  maxPrice?: number;
  categories: Category[];
  districts: District[];
  /**
   * `variants` are the word and its translations and synonyms; `related` are looser neighbours
   * (a genre's cousins, a broader word) that match at half the weight, so exact hits rank first.
   */
  terms: { word: string; variants: string[]; related?: string[] }[];
  chips: Chip[];
  /** Set for a semantic search (`semantic.ts`): each event's closeness to the phrase, and the least that counts. */
  similar?: Similar;
}

export interface Similar {
  scores: Map<string, number>;
  floor: number;
}

export interface SearchResult {
  event: TbilisiEvent;
  score: number;
  /**
   * Set when a date or time-of-day filter matched a later session of the event, not the one the
   * event's own `start` names: the start of the session that matched, so lists show that time.
   */
  at?: string;
}

export interface SearchOutcome {
  results: SearchResult[];
  /** True when no event matched every word and the results match only some. */
  relaxed: boolean;
  /** Filters `searchRelaxed` had to drop to find anything, in the order dropped. Empty for a plain search. */
  dropped: ChipKind[];
  /** True when `searchRelaxed` had to match the search words loosely (stems, inside words, more typos). */
  loosened: boolean;
}

// ---------------------------------------------------------------------------
// Tbilisi time

interface TbParts {
  y: number;
  m: number;
  d: number;
  dow: number;
  hour: number;
}

export function tbilisiParts(date: Date): TbParts {
  const t = new Date(date.getTime() + TZ_OFFSET);
  return {
    y: t.getUTCFullYear(),
    m: t.getUTCMonth(),
    d: t.getUTCDate(),
    dow: t.getUTCDay(),
    hour: t.getUTCHours() + t.getUTCMinutes() / 60,
  };
}

/** Tbilisi midnight, `addDays` days from the day of `date`. */
function midnight(date: Date, addDays = 0): Date {
  const p = tbilisiParts(date);
  return new Date(Date.UTC(p.y, p.m, p.d + addDays) - TZ_OFFSET);
}

function dayRange(now: Date, fromDay: number, days = 1) {
  // Both ends at 05:00, so last night's late shows are not listed again under the next day.
  return { from: new Date(midnight(now, fromDay).getTime() + NIGHT_TAIL), to: new Date(midnight(now, fromDay + days).getTime() + NIGHT_TAIL) };
}

// Labels follow the interface language (i18n.ts), so the chips read in it.
const dayLabel = () => dtf({ weekday: 'short', day: 'numeric', month: 'short' });
const dayNoMonth = () => dtf({ weekday: 'short', day: 'numeric' });
const monthOf = () => dtf({ month: 'numeric' });

/** "Wed 9 Dec", or a range: "Sat 12 – Sun 13 Dec", "Mon 28 Dec – Sun 3 Jan". */
function rangeLabel(from: Date, days: number): string {
  if (days === 1) return dayLabel().format(from);
  const to = new Date(from.getTime() + (days - 1) * DAY);
  const sameMonth = monthOf().format(from) === monthOf().format(to);
  return `${sameMonth ? dayNoMonth().format(from) : dayLabel().format(from)} – ${dayLabel().format(to)}`;
}

export type WhenSpec =
  | { kind: 'today' | 'tonight' | 'tomorrow' | 'this_week' | 'next_week' | 'this_weekend' }
  | { kind: 'weekday'; weekday: number }
  /** `month` counts from 0. A date already past this year means next year. */
  | { kind: 'date'; month: number; day: number }
  /** A whole month, from today if it is the current one. A month already past means next year. */
  | { kind: 'month'; month: number };

export interface ResolvedWhen {
  range: { from: Date; to: Date };
  label: string;
  /** Tonight also narrows the start hours. */
  hours?: [number, number];
}

/** Turns a date phrase, however it was recognised, into a time range against Tbilisi time. */
export function resolveWhen(spec: WhenSpec, clock: Date): ResolvedWhen {
  // Until 05:00 it is still the day before, as in the day strip and the list's headings.
  const now = new Date(clock.getTime() - NIGHT_TAIL);
  const today = tbilisiParts(now);
  switch (spec.kind) {
    case 'tonight':
      return { range: dayRange(now, 0), label: t('when.tonight'), hours: [17, 29] };
    case 'today':
      return { range: dayRange(now, 0), label: t('when.today') };
    case 'tomorrow':
      return { range: dayRange(now, 1), label: t('when.tomorrowOn', { range: rangeLabel(midnight(now, 1), 1) }) };
    case 'next_week': {
      const toMonday = today.dow === 0 ? 1 : 8 - today.dow;
      return { range: dayRange(now, toMonday, 7), label: t('when.nextWeek', { range: rangeLabel(midnight(now, toMonday), 7) }) };
    }
    case 'this_week': {
      const days = today.dow === 0 ? 1 : 8 - today.dow;
      return { range: dayRange(now, 0, days), label: t('when.thisWeek', { range: rangeLabel(midnight(now), days) }) };
    }
    case 'this_weekend': {
      const offset = today.dow === 6 || today.dow === 0 ? 0 : 6 - today.dow;
      const days = today.dow === 0 ? 1 : 2;
      return { range: dayRange(now, offset, days), label: t('when.weekendOn', { range: rangeLabel(midnight(now, offset), days) }) };
    }
    case 'weekday': {
      const offset = (spec.weekday - today.dow + 7) % 7;
      return { range: dayRange(now, offset), label: rangeLabel(midnight(now, offset), 1) };
    }
    case 'month': {
      let year = today.y;
      if (spec.month < today.m) year++;
      const first = Math.round((Date.UTC(year, spec.month, 1) - Date.UTC(today.y, today.m, today.d)) / DAY);
      const last = Math.round((Date.UTC(year, spec.month + 1, 1) - Date.UTC(today.y, today.m, today.d)) / DAY);
      const from = Math.max(first, 0);
      const name = dtf({ timeZone: 'UTC', month: 'long', year: year === today.y ? undefined : 'numeric' })
        .format(new Date(Date.UTC(year, spec.month, 1)));
      return { range: dayRange(now, from, last - from), label: name };
    }
    case 'date': {
      let year = today.y;
      if (Date.UTC(year, spec.month, spec.day) < Date.UTC(today.y, today.m, today.d)) year++;
      const offset = Math.round((Date.UTC(year, spec.month, spec.day) - Date.UTC(today.y, today.m, today.d)) / DAY);
      return { range: dayRange(now, offset), label: rangeLabel(midnight(now, offset), 1) };
    }
  }
}

// ---------------------------------------------------------------------------
// Vocabulary

const WEEKDAYS: Record<string, number> = {
  sunday: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, tues: 2, wednesday: 3,
  thursday: 4, thu: 4, thurs: 4, friday: 5, fri: 5, saturday: 6,
  воскресенье: 0, понедельник: 1, вторник: 2, среда: 3, среду: 3, четверг: 4,
  пятница: 5, пятницу: 5, суббота: 6, субботу: 6,
  კვირას: 0, ორშაბათს: 1, სამშაბათს: 2, ოთხშაბათს: 3, ხუთშაბათს: 4, პარასკევს: 5, შაბათს: 6,
};

const MONTHS: Record<string, number> = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3, may: 4,
  jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8, september: 8,
  oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11,
  января: 0, февраля: 1, марта: 2, апреля: 3, мая: 4, июня: 5, июля: 6, августа: 7,
  сентября: 8, октября: 9, ноября: 10, декабря: 11,
};

/** Start-hour windows on the 0–29 scale; 24–29 is after midnight. */
export const TIME_OF_DAY = {
  morning: { hours: [5, 12], get label() { return t('tod.morning'); } },
  afternoon: { hours: [12, 17], get label() { return t('tod.afternoon'); } },
  evening: { hours: [17, 23], get label() { return t('tod.evening'); } },
  late_night: { hours: [21, 29], get label() { return t('tod.late_night'); } },
} satisfies Record<string, { hours: [number, number]; readonly label: string }>;

const PARTS_OF_DAY: [string[], keyof typeof TIME_OF_DAY][] = [
  [['in the morning', 'morning', 'утром', 'დილით'], 'morning'],
  [['in the afternoon', 'afternoon', 'днём', 'днем', 'შუადღით'], 'afternoon'],
  [['in the evening', 'evening', 'вечером', 'საღამოს'], 'evening'],
  [['late night', 'late', 'night', 'ночью', 'ღამით'], 'late_night'],
];

const CATEGORY_WORDS: Record<Category, string[]> = {
  nightlife: ['nightlife', 'club', 'clubbing', 'party', 'parties', 'dancing', 'клуб', 'вечеринка', 'კლუბი'],
  music: ['music', 'concert', 'concerts', 'gig', 'gigs', 'live music', 'музыка', 'концерт', 'მუსიკა', 'კონცერტი'],
  theatre: ['theatre', 'theater', 'play', 'plays', 'drama', 'performance', 'театр', 'спектакль', 'თეატრი'],
  art: ['art', 'arts', 'exhibition', 'exhibitions', 'gallery', 'museum', 'выставка', 'искусство', 'გამოფენა'],
  drinks: ['wine', 'wines', 'drinks', 'drinking', 'tasting', 'вино', 'дегустация', 'ღვინო'],
  food: ['food', 'eat', 'eating', 'dinner', 'cooking', 'еда', 'кухня', 'საჭმელი'],
  market: ['market', 'markets', 'bazaar', 'fair', 'flea market', 'shopping', 'рынок', 'ярмарка', 'ბაზრობა'],
  outdoors: ['outdoors', 'outdoor', 'outside', 'nature', 'hike', 'hiking', 'на природе', 'поход'],
  family: ['family', 'kids', 'kid', 'children', 'child', 'with kids', 'детей', 'дети', 'ბავშვები'],
  film: ['film', 'films', 'movie', 'movies', 'cinema', 'кино', 'фильм', 'ფილმი', 'კინო'],
  comedy: ['comedy', 'standup', 'stand-up', 'stand up', 'comedian', 'funny', 'юмор', 'стендап', 'კომედია'],
  talks: ['talk', 'talks', 'speaker', 'conference', 'доклад', 'выступление', 'საუბარი'],
  lecture: ['lecture', 'lectures', 'лекция', 'лекции', 'ლექცია', 'ლექციები'],
  tour: ['tour', 'tours', 'walking tour', 'excursion', 'excursions', 'экскурсия', 'экскурсии', 'ექსკურსია', 'ტური'],
};

const DISTRICT_WORDS: Record<District, string[]> = {
  'Old Tbilisi': ['old tbilisi', 'old town', 'oldtown', 'abanotubani', 'старый город', 'старый тбилиси', 'ძველი თბილისი'],
  Sololaki: ['sololaki', 'сололаки', 'სოლოლაკი'],
  Mtatsminda: ['mtatsminda', 'rustaveli', 'мтацминда', 'руставели', 'მთაწმინდა'],
  Vera: ['vera', 'ვერა'],
  Vake: ['vake', 'ваке', 'ვაკე'],
  Saburtalo: ['saburtalo', 'сабуртало', 'საბურთალო'],
  Chugureti: ['chugureti', 'marjanishvili', 'чугурети', 'марджанишвили', 'ჩუღურეთი'],
  Didube: ['didube', 'дидубе', 'დიდუბე'],
  Avlabari: ['avlabari', 'авлабари', 'ავლაბარი'],
  Samgori: ['samgori', 'самгори', 'სამგორი'],
};

/** Words that stand for each other when matching event text. */
const SYNONYMS: string[][] = [
  ['techno', 'electronic', 'rave', 'техно', 'ტექნო'],
  ['jazz', 'джаз', 'ჯაზი'],
  ['ballet', 'балет', 'ბალეტი'],
  ['polyphony', 'choir', 'folk', 'полифония', 'хор', 'მრავალხმიანობა'],
  ['khinkali', 'хинкали', 'ხინკალი'],
  ['chacha', 'чача', 'ჭაჭა'],
  ['vintage', 'soviet', 'antiques', 'винтаж'],
  ['english', 'subtitles', 'surtitles'],
  ['running', 'run', 'race', 'бег'],
  ['christmas', 'new year', 'новый год', 'ახალი წელი'],
];

/**
 * Looser neighbours of a word, keyed by any word of a synonym group. They match at
 * `RELATED_WEIGHT`, so an exact hit on the word itself ranks first.
 */
const RELATED: Record<string, string[]> = {
  jazz: ['blues', 'swing', 'soul', 'improvisation'],
  techno: ['house', 'club', 'dj'],
  ballet: ['dance', 'opera'],
  polyphony: ['traditional', 'singing', 'ethnic'],
  khinkali: ['supra', 'dumplings', 'cuisine'],
  chacha: ['wine', 'tasting', 'spirits'],
  vintage: ['market', 'flea', 'retro'],
  running: ['marathon', 'sport', 'fitness'],
  christmas: ['market', 'lights', 'festive'],
  wine: ['qvevri', 'tasting', 'cellar'],
  concert: ['live', 'band', 'music'],
};

const STOPWORDS = new Set([
  'a', 'an', 'the', 'in', 'on', 'at', 'for', 'to', 'of', 'and', 'or', 'with', 'near', 'around',
  'me', 'show', 'find', 'any', 'some', 'something', 'things', 'thing', 'what', "what's", 'whats',
  'event', 'events', 'happening', 'going', 'is', 'are', 'there', 'do', 'i', 'can', 'tbilisi',
  'в', 'на', 'и', 'с', 'для', 'что', 'где', 'тбилиси', 'события',
  'და', 'თბილისში',
]);

// ---------------------------------------------------------------------------
// Parsing

const LETTER = '\\p{L}\\p{N}';

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A regex matching any of `alts` as whole words, optionally after a preposition. */
function phrase(alts: string[], prefix?: string[]): RegExp {
  const body = [...alts]
    .sort((a, b) => b.length - a.length)
    .map((a) => escapeRe(a).replace(/ /g, '\\s+'))
    .join('|');
  const pre = prefix ? `(?:(?:${prefix.join('|')})\\s+)?` : '';
  return new RegExp(`(?<![${LETTER}])${pre}(?:${body})(?![${LETTER}])`, 'gu');
}

/** For matching only: it can change string length, so never use it for span indices. */
export function normalize(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
}

class Masked {
  text: string;

  constructor(text: string) {
    this.text = text;
  }

  /** Calls `fn` for each match of `re`, then blanks the matches out so later rules ignore them. */
  take(re: RegExp, fn: (m: RegExpExecArray, span: Span) => void): void {
    const found: [RegExpExecArray, Span][] = [];
    re.lastIndex = 0;
    for (let m = re.exec(this.text); m; m = re.exec(this.text)) {
      if (m[0].length === 0) {
        re.lastIndex++;
        continue;
      }
      found.push([m, [m.index, m.index + m[0].length]]);
    }
    for (const [m, span] of found) {
      fn(m, span);
      this.text = this.text.slice(0, span[0]) + ' '.repeat(span[1] - span[0]) + this.text.slice(span[1]);
    }
  }
}

export function parseQuery(raw: string, now: Date): ParsedQuery {
  const q: ParsedQuery = { raw, categories: [], districts: [], terms: [], chips: [] };
  // Lower-casing keeps indices aligned with `raw` for these scripts, so spans can edit the input.
  const text = new Masked(raw.toLowerCase());

  // When ---------------------------------------------------------------
  const setWhen = (spec: WhenSpec, span: Span) => {
    const w = resolveWhen(spec, now);
    q.range ??= w.range;
    if (w.hours) q.hours ??= w.hours;
    q.chips.push({ kind: 'when', label: w.label, spans: [span] });
  };

  text.take(phrase(['tonight', 'tonite', 'this evening', 'сегодня вечером', 'ამაღამ']), (_m, span) =>
    setWhen({ kind: 'tonight' }, span),
  );
  text.take(phrase(['today', 'сегодня', 'დღეს']), (_m, span) => setWhen({ kind: 'today' }, span));
  text.take(phrase(['tomorrow', 'завтра', 'ხვალ']), (_m, span) => setWhen({ kind: 'tomorrow' }, span));
  text.take(phrase(['next week', 'на следующей неделе']), (_m, span) => setWhen({ kind: 'next_week' }, span));
  text.take(phrase(['this week', 'на этой неделе', 'ამ კვირაში']), (_m, span) => setWhen({ kind: 'this_week' }, span));
  text.take(
    phrase(['this weekend', 'the weekend', 'weekend', 'на выходных', 'выходные', 'შაბათ-კვირას'], ['on', 'at']),
    (_m, span) => setWhen({ kind: 'this_weekend' }, span),
  );
  text.take(phrase(Object.keys(WEEKDAYS), ['on', 'this', 'next', 'в']), (m, span) => {
    const word = m[0].split(/\s+/).pop()!;
    setWhen({ kind: 'weekday', weekday: WEEKDAYS[word]! }, span);
  });
  const monthAlt = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|');
  // "in January", "during march": a whole month. The preposition keeps "may" and "mar" from matching by accident.
  text.take(
    new RegExp(`(?<![${LETTER}])(?:in|during|for|в)\\s+(${monthAlt})(?![${LETTER}\\d])`, 'gu'),
    (m, span) => setWhen({ kind: 'month', month: MONTHS[m[1]!]! }, span),
  );
  const dateRes = [
    new RegExp(`(?<![${LETTER}])(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthAlt})(?![${LETTER}])`, 'gu'),
    new RegExp(`(?<![${LETTER}])(${monthAlt})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?![${LETTER}])`, 'gu'),
  ];
  for (const [i, re] of dateRes.entries()) {
    text.take(re, (m, span) => {
      const day = Number(i === 0 ? m[1] : m[2]);
      const month = MONTHS[(i === 0 ? m[2] : m[1])!]!;
      setWhen({ kind: 'date', month, day }, span);
    });
  }

  // Time of day ----------------------------------------------------------
  for (const [words, key] of PARTS_OF_DAY) {
    text.take(phrase(words), (_m, span) => {
      q.hours ??= [...TIME_OF_DAY[key].hours];
      q.chips.push({ kind: 'time', label: TIME_OF_DAY[key].label, spans: [span] });
    });
  }

  // Clock times: "after 9pm", "before 18:00", "at 8". A bare hour up to 11 is taken as evening.
  const intersect = (lo: number, hi: number) => {
    const [a, b] = q.hours ? [Math.max(q.hours[0], lo), Math.min(q.hours[1], hi)] : [lo, hi];
    q.hours = a < b ? [a, b] : [lo, hi];
  };
  text.take(
    new RegExp(
      `(?<![${LETTER}])(after|from|before|until|till|at|around)\\s+(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?(?![${LETTER}\\d:])(?!\\s*(?:₾|gel|lari|лари|ლარი))`,
      'gu',
    ),
    (m, span) => {
      let hour = Number(m[2]);
      const minutes = m[3] ? Number(m[3]) : 0;
      if (hour > 24 || minutes > 59) return;
      if (m[4] === 'pm' && hour < 12) hour += 12;
      else if (m[4] === 'am' && hour === 12) hour = 0;
      else if (!m[4] && !m[3] && hour >= 1 && hour <= 11) hour += 12;
      if (hour < 5) hour += 24; // after-midnight starts sit at 24–29
      const at = hour + minutes / 60;
      const clock = `${String(hour % 24).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
      const word = m[1]!;
      if (word === 'after' || word === 'from') {
        intersect(at, 29);
        q.chips.push({ kind: 'time', label: t('time.after', { clock }), spans: [span] });
      } else if (word === 'before' || word === 'until' || word === 'till') {
        intersect(5, at);
        q.chips.push({ kind: 'time', label: t('time.before', { clock }), spans: [span] });
      } else {
        intersect(at - 1, at + 1);
        q.chips.push({ kind: 'time', label: t('time.around', { clock }), spans: [span] });
      }
    },
  );

  // Price ----------------------------------------------------------------
  const setPrice = (max: number, span: Span) => {
    q.maxPrice = Math.min(q.maxPrice ?? Infinity, max);
    q.chips.push({ kind: 'price', label: max === 0 ? t('price.free') : t('price.under', { n: max }), spans: [span] });
  };
  text.take(
    phrase(['for free', 'free entry', 'free', 'бесплатно', 'бесплатные', 'бесплатный', 'უფასო']),
    (_m, span) => setPrice(0, span),
  );
  text.take(
    new RegExp(
      `(?<![${LETTER}])(?:under|below|less than|cheaper than|up to|max|до|<=?)\\s*(?:₾|gel\\s*)?(\\d+)\\s*(?:₾|gel|lari|лари|ლარი)?(?![${LETTER}])`,
      'gu',
    ),
    (m, span) => setPrice(Number(m[1]), span),
  );
  text.take(phrase(['cheap', 'budget', 'inexpensive', 'дешево', 'недорого', 'იაფი']), (_m, span) => setPrice(20, span));

  // Where ----------------------------------------------------------------
  for (const [district, words] of Object.entries(DISTRICT_WORDS) as [District, string[]][]) {
    text.take(phrase(words, ['in', 'near', 'around', 'в', 'на']), (_m, span) => {
      if (!q.districts.includes(district)) q.districts.push(district);
      addChip(q, 'district', districtLabel(district), span);
    });
  }

  // What -----------------------------------------------------------------
  for (const [category, words] of Object.entries(CATEGORY_WORDS) as [Category, string[]][]) {
    text.take(phrase(words), (_m, span) => {
      if (!q.categories.includes(category)) q.categories.push(category);
      addChip(q, 'category', CATEGORIES[category].label, span);
    });
  }

  // Multi-word synonyms ("new year") before splitting into words.
  for (const group of SYNONYMS) {
    const multi = group.filter((w) => w.includes(' '));
    if (multi.length === 0) continue;
    text.take(phrase(multi), (m, span) => addTerm(q, m[0], group, span));
  }

  // Everything else is free text.
  for (const m of text.text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)) {
    const word = m[0];
    if (STOPWORDS.has(word) || (word.length < 2 && !/\d/.test(word))) continue;
    const group = SYNONYMS.find((g) => g.includes(word)) ?? SYNONYMS.find((g) => isGeorgian(word) && g.some((w) => isGeorgian(w) && stem(w) === stem(word))) ?? [word];
    addTerm(q, word, group, [m.index, m.index + word.length]);
  }

  return q;
}

function addTerm(q: ParsedQuery, word: string, variants: string[], span: Span) {
  const own = variants.map(normalize);
  const related = [...new Set(variants.flatMap((v) => RELATED[v] ?? []))]
    .map(normalize)
    .filter((r) => !own.includes(r));
  q.terms.push(related.length ? { word, variants: own, related } : { word, variants: own });
  q.chips.push({ kind: 'term', label: `“${word}”`, spans: [span] });
}

/** The query with the given chip's text cut out. */
/** Adds a chip, or the span to the chip that already says the same ("wine tasting" is one category twice). */
function addChip(q: ParsedQuery, kind: ChipKind, label: string, span: Span): void {
  const same = q.chips.find((c) => c.kind === kind && c.label === label);
  if (same) same.spans.push(span);
  else q.chips.push({ kind, label, spans: [span] });
}

export function removeChip(raw: string, chip: Chip): string {
  let out = raw;
  for (const [start, end] of [...chip.spans].sort((a, b) => b[0] - a[0])) {
    out = out.slice(0, start) + out.slice(end);
  }
  return out.replace(/\s{2,}/g, ' ').trim();
}

// ---------------------------------------------------------------------------
// Matching

type Field = 'title' | 'tags' | 'venue' | 'place' | 'description';
const FIELD_WEIGHT: Record<Field, number> = { title: 3, tags: 2.5, venue: 2, place: 1.5, description: 1 };

const tokenCache = new WeakMap<TbilisiEvent, Record<Field, string[]>>();
const latinCache = new WeakMap<TbilisiEvent, Record<Field, string[]>>();

function words(s: string): string[] {
  return normalize(s).match(/[\p{L}\p{N}]+/gu) ?? [];
}

function tokens(e: TbilisiEvent): Record<Field, string[]> {
  let t = tokenCache.get(e);
  if (!t) {
    t = {
      title: words(`${e.title} ${e.titleKa ?? ''}`),
      tags: words(e.tags.join(' ')),
      venue: words(e.venue),
      place: words(`${e.district ?? ''} ${e.categories.map((c) => englishCategoryLabel(c)).join(' ')}`),
      description: words(e.description),
    };
    tokenCache.set(e, t);
  }
  return t;
}

/** The same tokens spelt in Latin letters, for matching across scripts. */
function latinTokens(e: TbilisiEvent): Record<Field, string[]> {
  let t = latinCache.get(e);
  if (!t) {
    const src = tokens(e);
    t = {} as Record<Field, string[]>;
    for (const field of Object.keys(src) as Field[]) t[field] = [...new Set(src[field].map(latinize))];
    latinCache.set(e, t);
  }
  return t;
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length]!;
}

/**
 * Georgian case endings and postpositions, longest first: plural (-ები and its cases), then
 * genitive, instrumental, adverbial, ergative, "in", "on", "to/with", "from", and the bare vowels.
 */
const KA_ENDINGS =
  /(ებისთვის|ისთვის|ებთან|ებიდან|ებში|ებზე|ებით|ების|ებს|ები|ებ|ამდე|მდე|სთან|თან|დან|ში|ზე|ით|ის|ად|მა|ს|ი|ო|ა|ე|უ)$/u;

const isGeorgian = (w: string) => /[\u10D0-\u10FF]/u.test(w);

const KA_VOWEL_ENDINGS = /(ებ|ი|ო|ა|ე|უ)$/u;

/** Cuts a common ending, so "concerts" and "ჯაზში" meet "concert" and "ჯაზი". */
export function stem(w: string): string {
  if (isGeorgian(w)) {
    // Georgian letters carry more than Latin ones, so a two-letter stem is still a stem.
    // Then once more, only a final vowel or ებ, because a case ending can sit on one:
    // რესპუბლიკა-ში, ღამე-ს, ცხოვრებ-ა-ს. A second case ending would cut თბილისი to თბილ ("warm").
    let t = w.replace(KA_ENDINGS, '');
    if (t.length < 2) return w;
    const bare = t.replace(KA_VOWEL_ENDINGS, '');
    if (bare.length >= 2) t = bare;
    return t;
  }
  const t = w.replace(/(ing|es|ed|s)$/u, '');
  return t.length >= 3 ? t : w;
}

/** How well one query word matches one word of event text, from 0 to 1. `loose` adds weaker matches. */
function wordMatch(variant: string, token: string, loose = false): number {
  const strict = strictMatch(variant, token);
  if (strict > 0 || !loose) return strict;
  if (variant.length >= 4 && stem(variant) === stem(token)) return 0.5;
  if (variant.length >= 4 && token.includes(variant)) return 0.35;
  if (variant.length >= 5 && Math.abs(token.length - variant.length) <= 2 && levenshtein(variant, token) <= 2) return 0.3;
  return 0;
}

function strictMatch(variant: string, token: string): number {
  if (token === variant) return 1;
  if (variant.length >= 3 && token.startsWith(variant)) return 0.8;
  const allowed = variant.length >= 8 ? 2 : variant.length >= 4 ? 1 : 0;
  if (allowed > 0 && Math.abs(token.length - variant.length) <= allowed && levenshtein(variant, token) <= allowed) {
    return 0.6;
  }
  return 0;
}

/** A match through transliteration counts a little less than the same word in the same script. */
const LATIN_PENALTY = 0.9;

function bestMatch(fields: Record<Field, string[]>, variants: string[], loose: boolean): number {
  let best = 0;
  for (const field of Object.keys(fields) as Field[]) {
    for (const token of fields[field]) {
      for (const v of variants) {
        // Multi-word variants ("new year") match on their first word.
        const s = wordMatch(v.split(' ')[0]!, token, loose) * FIELD_WEIGHT[field];
        if (s > best) best = s;
      }
    }
  }
  return best;
}

/** A match on a related word counts half as much as one on the word or its synonyms. */
export const RELATED_WEIGHT = 0.5;

function termScore(e: TbilisiEvent, term: ParsedQuery['terms'][number], loose: boolean): number {
  const scoreOf = (variants: string[]) => {
    const direct = bestMatch(tokens(e), variants, loose);
    const latin = bestMatch(latinTokens(e), variants.map(latinize), loose) * LATIN_PENALTY;
    return Math.max(direct, latin);
  };
  const exact = scoreOf(term.variants);
  if (!term.related?.length || exact >= 1) return exact;
  return Math.max(exact, scoreOf(term.related) * RELATED_WEIGHT);
}

/** Does one session, from `start` to `end`, fit the date and time-of-day filters? */
function sessionPasses(startMs: number, endMs: number, q: ParsedQuery): boolean {
  if (q.range && !(startMs < q.range.to.getTime() && endMs > q.range.from.getTime())) return false;
  if (q.hours && endMs - startMs <= 12 * HOUR) {
    let h = tbilisiParts(new Date(startMs)).hour;
    if (h < 5) h += 24;
    if (h < q.hours[0] || h >= q.hours[1]) return false;
  }
  return true;
}

/** The session a date or time filter matched, when it is not the event's own `start`. */
function matchedStart(e: TbilisiEvent, q: ParsedQuery): string | undefined {
  if (!q.range && !q.hours) return undefined;
  // The session that *starts* inside the range: a showing at 21:30 that runs past midnight overlaps
  // the next day too, but it is not that day's showing.
  const starts = [e.start, ...(e.moreStarts ?? [])];
  const startsInside = (s: string) => {
    const t = Date.parse(s);
    if (q.range && !(t >= q.range.from.getTime() && t < q.range.to.getTime())) return false;
    return sessionPasses(t, s === e.start ? eventEnd(e).getTime() : t + DEFAULT_DURATION_MS, q);
  };
  // Else a session that only runs into the range (a late showing past midnight), the next best.
  const overlaps = (s: string) => sessionPasses(Date.parse(s), s === e.start ? eventEnd(e).getTime() : Date.parse(s) + DEFAULT_DURATION_MS, q);
  const best = starts.find(startsInside) ?? starts.find(overlaps);
  return best && best !== e.start ? best : undefined;
}

function passesFilters(e: TbilisiEvent, q: ParsedQuery): boolean {
  if (q.range || q.hours) {
    const start = Date.parse(e.start);
    const fits =
      sessionPasses(start, eventEnd(e).getTime(), q) ||
      (e.moreStarts ?? []).some((s) => {
        const t = Date.parse(s);
        return sessionPasses(t, t + DEFAULT_DURATION_MS, q);
      });
    if (!fits) return false;
  }
  // An event with no known price can't be said to be free or under a limit.
  if (q.maxPrice !== undefined && (e.priceGel === null || e.priceGel > q.maxPrice)) return false;
  if (q.categories.length && !e.categories.some((c) => q.categories.includes(c))) return false;
  if (q.districts.length && (!e.district || !q.districts.includes(e.district))) return false;
  return true;
}

export function searchEvents(events: TbilisiEvent[], q: ParsedQuery, now: Date, loose = false): SearchOutcome {
  const nowMs = now.getTime();
  const candidates = events.filter((e) => eventEnd(e).getTime() > nowMs && passesFilters(e, q));

  const scored = candidates.map((event) => {
    const perTerm = q.terms.map((t) => termScore(event, t, loose));
    return { event, perTerm, score: perTerm.reduce((a, b) => a + b, 0), at: matchedStart(event, q) };
  });

  let relaxed = false;
  let kept = scored.filter((s) => s.perTerm.every((x) => x > 0));
  if (!q.similar && kept.length === 0 && q.terms.length > 0) {
    kept = scored.filter((s) => s.score > 0);
    relaxed = kept.length > 0;
  }

  const when = (s: { event: TbilisiEvent; at?: string }) => Math.max(Date.parse(s.at ?? s.event.start), nowMs);
  // Equal scores among search words: editors' picks first, sold-out ones last, then the soonest.
  // With no words the list is plain date order.
  const rank = (e: TbilisiEvent) => (q.terms.length === 0 && !q.similar ? 0 : e.soldOut ? 2 : e.featured ? 0 : 1);
  const order = (a: (typeof scored)[number], b: (typeof scored)[number]) =>
    b.score - a.score || rank(a.event) - rank(b.event) || when(a) - when(b);
  if (q.similar) kept = fuse(q.terms.length ? kept.sort(order) : [], scored, q.similar);
  kept.sort(order);
  return {
    results: kept.map(({ event, score, at }) => (at ? { event, score, at } : { event, score })),
    relaxed,
    dropped: [],
    loosened: loose && kept.length > 0,
  };
}

/** The constant of reciprocal rank fusion: how little the very top of either list outweighs the rest. */
const RRF_K = 60;

/**
 * Merges the events that have every search word with those close enough in meaning, by reciprocal
 * rank fusion: each list adds 1 / (k + position), so an event high in both comes first. Words keep
 * names and titles on top; meaning finds what no word matches.
 */
function fuse<T extends { event: TbilisiEvent; score: number }>(byWords: T[], all: T[], { scores, floor }: Similar): T[] {
  const byMeaning = all
    .filter((s) => (scores.get(s.event.id) ?? -Infinity) >= floor)
    .sort((a, b) => scores.get(b.event.id)! - scores.get(a.event.id)!);
  const fused = new Map<T, number>();
  for (const list of [byWords, byMeaning]) {
    list.forEach((s, i) => fused.set(s, (fused.get(s) ?? 0) + 1 / (RRF_K + i + 1)));
  }
  return [...fused].map(([s, score]) => ({ ...s, score }));
}

/**
 * Filters to give up, cheapest first, when nothing matches: where, then what time of day, price,
 * date and finally the kind of event. The search words are never dropped, or everything would match.
 */
const RELAX_ORDER: { kind: ChipKind; has: (q: ParsedQuery) => boolean; drop: (q: ParsedQuery) => ParsedQuery }[] = [
  { kind: 'district', has: (q) => q.districts.length > 0, drop: (q) => ({ ...q, districts: [] }) },
  { kind: 'time', has: (q) => q.hours !== undefined, drop: ({ hours: _, ...q }) => q },
  { kind: 'price', has: (q) => q.maxPrice !== undefined, drop: ({ maxPrice: _, ...q }) => q },
  { kind: 'when', has: (q) => q.range !== undefined, drop: ({ range: _, ...q }) => q },
  { kind: 'category', has: (q) => q.categories.length > 0, drop: (q) => ({ ...q, categories: [] }) },
];

/**
 * Like `searchEvents`, but when nothing matches it drops filters one kind at a time, in
 * `RELAX_ORDER`, until something does, and says which it dropped. Chips are left alone: the
 * caller keeps showing what was asked for and explains the difference.
 */
export function searchRelaxed(events: TbilisiEvent[], q: ParsedQuery, now: Date): SearchOutcome {
  let outcome = searchEvents(events, q, now);
  if (outcome.results.length > 0) return outcome;
  // Loosen the words first: a typo or an ending is likelier than a wrong filter. A semantic search
  // already allows for those.
  const hasTerms = q.terms.length > 0 && !q.similar;
  if (hasTerms) {
    outcome = searchEvents(events, q, now, true);
    if (outcome.results.length > 0) return outcome;
  }
  const dropped: ChipKind[] = [];
  let current = q;
  for (const step of RELAX_ORDER) {
    if (!step.has(current)) continue;
    current = step.drop(current);
    dropped.push(step.kind);
    outcome = searchEvents(events, current, now, hasTerms);
    if (outcome.results.length > 0) return { ...outcome, dropped };
  }
  return { results: [], relaxed: false, dropped: [], loosened: false };
}
