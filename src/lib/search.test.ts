import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EVENTS, MOCK_NOW } from '../data/events.ts';
import { parseQuery, removeChip, searchEvents, searchRelaxed, stem } from './search.ts';

const now = new Date(MOCK_NOW); // Tuesday 8 Dec 2026, 18:00 in Tbilisi

function ids(query: string): string[] {
  return searchEvents(EVENTS, parseQuery(query, now), now).results.map((r) => r.event.id);
}

test('an empty query lists upcoming events by date, with ongoing ones first', () => {
  const all = ids('');
  assert.equal(all[0], 'contemporary-painting');
  assert.equal(all.length, EVENTS.length);
});

test('tonight keeps evening events on the mock day', () => {
  assert.deepEqual(ids('tonight').sort(), ['contemporary-painting', 'saperavi-after-dark', 'trio-mtkvari'].sort());
});

test('weekend resolves to Saturday and Sunday', () => {
  const q = parseQuery('free things this weekend', now);
  assert.equal(q.maxPrice, 0);
  assert.match(q.chips.find((c) => c.kind === 'when')!.label, /Sat 12 – Sun 13 Dec/);
  assert.deepEqual(
    ids('free things this weekend').sort(),
    ['art-nouveau-walk', 'dry-bridge-flea', 'fabrika-winter-market', 'lisi-winter-run', 'mtatsminda-sunset-hike'].sort(),
  );
});

test('friday night finds the club night that starts just before midnight', () => {
  assert.ok(ids('techno friday night').includes('bassiani-friday'));
  assert.ok(!ids('techno friday night').includes('basement-noise'));
});

test('Samgori is a district in three scripts', () => {
  for (const w of ['samgori', 'самгори', 'სამგორი']) assert.deepEqual(parseQuery(`film in ${w}`, now).districts, ['Samgori']);
});

test('price, district and category combine', () => {
  const q = parseQuery('jazz in Sololaki under 30 lari', now);
  assert.deepEqual(q.districts, ['Sololaki']);
  assert.equal(q.maxPrice, 30);
  assert.deepEqual(ids('jazz in Sololaki under 30 lari'), ['trio-mtkvari']);
});

test('Georgian and Russian keywords are understood', () => {
  assert.deepEqual(parseQuery('ღვინო', now).categories, ['drinks']);
  assert.deepEqual(ids('балет в субботу'), ['swan-lake']);
});

test('typos still match', () => {
  assert.deepEqual(ids('hamlett'), ['hamlet-rustaveli']);
  assert.ok(ids('khinkaly').includes('khinkali-masterclass'));
});

test('when not every word matches, results are relaxed rather than empty', () => {
  const out = searchEvents(EVENTS, parseQuery('ballet zzzqqq', now), now);
  assert.equal(out.relaxed, true);
  assert.equal(out.results[0]!.event.id, 'swan-lake');
});

test('removing a chip cuts its words out of the query', () => {
  const q = parseQuery('free jazz in Vake tomorrow', now);
  const district = q.chips.find((c) => c.kind === 'district')!;
  assert.equal(removeChip(q.raw, district), 'free jazz tomorrow');
});

test('booking links are https, and free events are never sold as tickets', () => {
  for (const e of EVENTS) {
    if (!e.booking) continue;
    assert.ok(e.booking.url.startsWith('https://'), e.id);
    if (e.priceGel === 0) assert.notEqual(e.booking.kind, 'tickets', e.id);
  }
});

test('an event with several sessions matches a date filter on any of them', () => {
  const saturday = parseQuery('saturday', now);
  const event = { ...EVENTS.find((e) => e.id === 'saperavi-after-dark')!, id: 'multi', moreStarts: ['2026-12-12T20:00:00+04:00'] };
  const base = { ...event, moreStarts: undefined };
  assert.equal(searchEvents([base], saturday, now).results.length, 0);
  assert.equal(searchEvents([event], saturday, now).results.length, 1);
  // The time of day applies to the session that matched: 20:00 is evening, not morning.
  assert.equal(searchEvents([event], parseQuery('saturday morning', now), now).results.length, 0);
  assert.equal(searchEvents([event], parseQuery('saturday evening', now), now).results.length, 1);
});

test('events with an unknown price or district are never "free", "cheap" or in a district', () => {
  const unknown = { ...EVENTS[0]!, id: 'unknown', priceGel: null, district: undefined };
  const out = (q: string) => searchEvents([unknown], parseQuery(q, now), now).results.length;
  assert.equal(out('free'), 0);
  assert.equal(out('under 50 lari'), 0);
  assert.equal(out('in Vera'), 0);
  assert.equal(out(''), 1);
});

test('clock times narrow the start hours', () => {
  const hours = (q: string) => parseQuery(q, now).hours;
  assert.deepEqual(hours('after 9pm'), [21, 29]);
  assert.deepEqual(hours('after 21:30'), [21.5, 29]);
  assert.deepEqual(hours('before 6 pm'), [5, 18]);
  assert.deepEqual(hours('at 8'), [19, 21]); // a bare hour is the evening one
  assert.deepEqual(hours('around 11am'), [10, 12]);
  assert.deepEqual(hours('after 1am'), [25, 29]);
  assert.deepEqual(hours('tonight after 21'), [21, 29]);
  assert.equal(parseQuery('after 9pm', now).chips[0]!.label, 'After 21:00');
});

test('numbers that are not clock times stay prices or words', () => {
  assert.equal(parseQuery('under 30 lari', now).hours, undefined);
  assert.equal(parseQuery('at 30 lari', now).hours, undefined);
  assert.equal(parseQuery('up to 50', now).maxPrice, 50);
  assert.equal(parseQuery('room at 99', now).hours, undefined);
});

test('after 9pm finds the late jazz set, and not the early show', () => {
  assert.ok(ids('jazz after 8pm').includes('trio-mtkvari'));
  assert.ok(!ids('after 10pm').includes('saperavi-after-dark')); // 19:30
});

test('a month name after "in" means the whole month', () => {
  const q = parseQuery('in January', now);
  assert.equal(q.chips[0]!.label, 'January 2027');
  assert.equal(q.range!.from.toISOString(), '2027-01-01T01:00:00.000Z'); // 1 Jan 05:00 Tbilisi, where the site's day begins
  assert.ok(ids('concert in december').length > 0);
  assert.equal(parseQuery('may i find jazz', now).range, undefined);
  assert.equal(parseQuery('in december', now).range!.from.toISOString(), '2026-12-08T01:00:00.000Z'); // today, not the 1st
});

test('two words for one category make one chip, and removing it removes both', () => {
  const q = parseQuery('wine tasting', new Date(MOCK_NOW));
  const wine = q.chips.filter((c) => c.kind === 'category');
  assert.equal(wine.length, 1);
  assert.equal(removeChip('wine tasting', wine[0]), '');
});

test('with no match, filters are dropped in order and named', () => {
  const rules = (q: string) => searchRelaxed(EVENTS, parseQuery(q, now), now);
  const a = rules('jazz in Vera tomorrow');
  assert.equal(searchEvents(EVENTS, parseQuery('jazz in Vera tomorrow', now), now).results.length, 0);
  assert.deepEqual(a.dropped, ['district', 'when']);
  assert.equal(a.results[0]!.event.id, 'trio-mtkvari');
  // A query that already matches is left alone.
  assert.deepEqual(rules('ballet').dropped, []);
  // The words themselves are never dropped, so nonsense stays empty.
  const none = rules('zzzqq in Vera');
  assert.equal(none.results.length, 0);
  assert.deepEqual(none.dropped, []);
});

test('rule parser adds related words, which rank below exact hits', () => {
  const q = parseQuery('techno', now);
  assert.ok(q.terms[0]!.related?.includes('house'));
  assert.ok(!q.terms[0]!.related?.includes('techno'));
  assert.equal(parseQuery('khachapuri', now).terms[0]!.related, undefined);
});

test('searchRelaxed loosens words (endings, bigger typos) before dropping filters', () => {
  const strict = searchEvents(EVENTS, parseQuery('jazzes', now), now);
  assert.equal(strict.results.length, 0);
  const out = searchRelaxed(EVENTS, parseQuery('jazzes', now), now);
  assert.ok(out.loosened);
  assert.deepEqual(out.dropped, []);
  assert.ok(out.results.some((r) => r.event.id === 'trio-mtkvari'));
  assert.equal(searchRelaxed(EVENTS, parseQuery('jazz', now), now).loosened, false);
  assert.equal(searchRelaxed(EVENTS, parseQuery('qqqzzz', now), now).results.length, 0);
});

test('Georgian endings: ჯაზში and ჯაზების mean jazz, and მასტერკლასებში is loosened to მასტერკლასი', () => {
  for (const q of ['ჯაზში', 'ჯაზების', 'ჯაზის']) {
    const out = searchRelaxed(EVENTS, parseQuery(q, now), now);
    assert.ok(out.results.some((r) => r.event.id === 'trio-mtkvari'), q);
  }
  const loose = searchRelaxed(EVENTS, parseQuery('მასტერკლასებში', now), now);
  assert.ok(loose.loosened);
  assert.ok(loose.results.length > 0);
  assert.equal(searchRelaxed(EVENTS, parseQuery('ჯაგური', now), now).results.length, 0);
});

test('Georgian stems join the forms seen in crawled titles, and keep different words apart', () => {
  const same = [
    ['რესპუბლიკა', 'რესპუბლიკაში'], ['ღამე', 'ღამეს', 'ღამის'], ['ცხოვრება', 'ცხოვრების'],
    ['თეატრი', 'თეატრია', 'თეატრში'], ['თბილისი', 'თბილისის', 'თბილისში', 'თბილისიდან'],
    ['ადამიანი', 'ადამიანები', 'ადამიანის'], ['ღვინო', 'ღვინის'], ['ჯაზი', 'ჯაზში', 'ჯაზების'],
  ];
  for (const forms of same) assert.equal(new Set(forms.map(stem)).size, 1, forms.join(' '));
  assert.notEqual(stem('თბილისი'), stem('თბილი')); // the city is not "warm"
  assert.notEqual(stem('ღვინო'), stem('ღამე'));
  assert.equal(stem('concerts'), 'concert');
});

test('a date filter that matches a later session reports that session', () => {
  const base = EVENTS[0]!;
  const multi = { ...base, id: 'multi', start: '2026-12-09T20:00:00+04:00', end: undefined, moreStarts: ['2026-12-12T20:00:00+04:00'], categories: [], district: undefined, priceGel: 10 };
  const q = parseQuery('this weekend', now);
  const hit = searchEvents([multi], q, now).results[0]!;
  assert.equal(hit.at, '2026-12-12T20:00:00+04:00');
  // Its own next start fits: nothing to report.
  const early = searchEvents([multi], parseQuery('tomorrow', now), now).results[0]!;
  assert.equal(early.at, undefined);
  // Without a date or time filter there is nothing to report either.
  assert.equal(searchEvents([multi], parseQuery('', now), now).results[0]!.at, undefined);
});

test('the list is ordered by the session that matched', () => {
  const base = EVENTS[0]!;
  const mk = (id: string, start: string, more: string[]) => ({ ...base, id, start, end: undefined, moreStarts: more, categories: [], district: undefined });
  // `a` starts earlier but its weekend showing is later than `b`'s.
  const a = mk('a', '2026-12-09T20:00:00+04:00', ['2026-12-13T20:00:00+04:00']);
  const b = mk('b', '2026-12-10T20:00:00+04:00', ['2026-12-12T20:00:00+04:00']);
  const out = searchEvents([a, b], parseQuery('this weekend', now), now).results.map((r) => r.event.id);
  assert.deepEqual(out, ['b', 'a']);
});

test('a showing that runs past midnight is not the next day\'s showing', () => {
  const base = EVENTS[0]!;
  const e = { ...base, id: 'late', start: '2026-12-12T21:30:00+04:00', end: undefined, categories: [], district: undefined,
    moreStarts: ['2026-12-13T19:00:00+04:00'] };
  // Saturday 21:30 + 3 h overlaps Sunday, but Sunday has its own showing at 19:00.
  const hit = searchEvents([e], parseQuery('sunday', now), now).results[0]!;
  assert.equal(hit.at, '2026-12-13T19:00:00+04:00');
});

test('among equal matches, editors\' picks come first and sold-out events last', () => {
  const base = EVENTS.find((e) => e.title)!;
  const mk = (id: string, extra: object, start: string) => ({ ...base, id, title: 'Zebra night', titleKa: undefined, tags: [], venue: 'X', description: '', categories: [], featured: false, soldOut: false, start, end: undefined, moreStarts: undefined, ...extra });
  const t0 = Date.parse(MOCK_NOW);
  const at = (h: number) => new Date(t0 + h * 3600_000).toISOString();
  const events = [mk('sold', { soldOut: true }, at(5)), mk('plain', {}, at(6)), mk('pick', { featured: true }, at(30))];
  const ids = searchEvents(events as never, parseQuery('zebra', new Date(MOCK_NOW)), new Date(MOCK_NOW)).results.map((r) => r.event.id);
  assert.deepEqual(ids, ['pick', 'plain', 'sold']);
});
