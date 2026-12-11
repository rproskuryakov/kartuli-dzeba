import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { DISTRICTS } from '../data/events.ts';
import { DICT } from './i18n-dict.ts';
import { CATEGORIES } from '../data/events.ts';
import { dayHeading, TIME_BANDS } from './days.ts';
import { chipsOf, emptyFilters } from './filters.ts';
import { priceLabel } from './format.ts';
import { LANGS, savedLang, setLang, t, tn } from './i18n.ts';
import { parseQuery } from './search.ts';

afterEach(() => setLang('en'));

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test('Georgian and Russian have every English entry, and no strays', () => {
  const english = Object.keys(DICT.en).filter((k) => !/\.(one|few|many)$/.test(k));
  for (const lang of ['ka', 'ru'] as const) {
    for (const key of english) assert.ok(key in DICT[lang], `${lang} is missing ${key}`);
    const known = new Set(Object.keys(DICT.en).map((k) => k.replace(/\.(one|few|many|other)$/, '')));
    for (const key of Object.keys(DICT[lang])) assert.ok(known.has(key.replace(/\.(one|few|many|other)$/, '')), `${lang} has an unknown ${key}`);
  }
});

test('translations keep the same {placeholders}', () => {
  for (const [key, text] of Object.entries(DICT.en)) {
    for (const lang of ['ka', 'ru'] as const) {
      const other = DICT[lang][key];
      if (other !== undefined) assert.deepEqual(placeholders(other), placeholders(text), `${lang} ${key}`);
    }
  }
});

test('Russian has all four plural forms of each counted phrase', () => {
  const counted = new Set(Object.keys(DICT.en).filter((k) => k.endsWith('.one')).map((k) => k.slice(0, -4)));
  for (const base of counted) {
    for (const form of ['one', 'few', 'many', 'other']) assert.ok(`${base}.${form}` in DICT.ru, `ru ${base}.${form}`);
  }
});

test('every category and district has a name in each language', () => {
  for (const lang of LANGS) {
    for (const c of Object.keys(CATEGORIES)) assert.ok(DICT[lang][`cat.${c}`], `${lang} cat.${c}`);
    for (const d of DISTRICTS) assert.ok(DICT[lang][`district.${d}`], `${lang} district.${d}`);
  }
});

test('the search placeholders are phrases the search understands', () => {
  for (const lang of ['ka', 'ru'] as const) {
    const phrase = DICT[lang]['search.placeholder']!.match(/[«„]([^»“]+)[»“]/)![1]!;
    const q = parseQuery(phrase, new Date('2026-12-10T12:00:00+04:00'));
    assert.ok(q.chips.length >= 2, `${lang}: "${phrase}" gave ${q.chips.map((c) => c.label).join(', ')}`);
  }
});

test('t falls back to English, then to the key', () => {
  setLang('ru');
  assert.equal(t('when.today'), 'Сегодня');
  assert.equal(t('no.such.key'), 'no.such.key');
  assert.equal(t('tip.link', { name: 'Boosty' }), 'Поддержать на Boosty (откроется в новой вкладке)');
});

test('counted phrases use the language\'s plural forms', () => {
  setLang('ru');
  assert.equal(tn('list.count', 1), '1 событие');
  assert.equal(tn('list.count', 3), '3 события');
  assert.equal(tn('list.count', 5), '5 событий');
  assert.equal(tn('list.count', 21), '21 событие');
  setLang('en');
  assert.equal(tn('list.count', 1), '1 event');
  assert.equal(tn('list.count', 2), '2 events');
  setLang('ka');
  assert.equal(tn('list.count', 7), '7 ღონისძიება');
});

test('the saved language is read safely', () => {
  assert.equal(savedLang({ getItem: () => 'ka' }), 'ka');
  assert.equal(savedLang({ getItem: () => 'de' }), 'en');
  assert.equal(savedLang({ getItem: () => null }), 'en');
  assert.equal(savedLang({ getItem: () => { throw new Error('blocked'); } }), 'en');
  assert.equal(savedLang(undefined), 'en');
});

test('labels made by the search, the filters and the lists follow the language', () => {
  const now = new Date('2026-12-10T12:00:00+04:00');
  setLang('ru');
  assert.equal(dayHeading(new Date('2026-12-11T10:00:00+04:00'), now), 'Завтра');
  assert.equal(TIME_BANDS.evening.heading, 'Вечер · с 18:00');
  assert.equal(CATEGORIES.music.label, 'Музыка');
  assert.equal(priceLabel({ priceGel: 0 } as never), 'Бесплатно');
  assert.equal(priceLabel({ priceGel: 30 } as never), '₾30');
  assert.deepEqual(chipsOf({ ...emptyFilters(), when: 'weekend', price: 'u30' }, { cat: () => '' }).map((c) => c.label), ['В выходные', 'До ₾30']);
  assert.equal(parseQuery('jazz this weekend', now).chips[0]!.label.startsWith('Выходные · '), true);
  setLang('ka');
  assert.equal(parseQuery('free', now).chips[0]!.label, 'უფასო');
});

test('the search finds the same events whatever the language', async () => {
  const { searchEvents } = await import('./search.ts');
  const { EVENTS, MOCK_NOW } = await import('../data/events.ts');
  const now = new Date(MOCK_NOW);
  const ids = () => searchEvents(EVENTS, parseQuery('music', now), now).results.map((r) => r.event.id);
  const english = ids();
  setLang('ru');
  assert.deepEqual(ids(), english);
});
