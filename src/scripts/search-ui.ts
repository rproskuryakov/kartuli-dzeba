/**
 * Client side of the page. The search box, the filter panel and the chips share one state
 * (`Filters`): typing fills it in, clicking an option changes it, and the list, the counts and the
 * URL follow. The rows are server-rendered; this script only shows, hides and reorders them, fills
 * in the preview panel, and drives the suggestion list (ARIA combobox pattern).
 */
import './i18n.ts'; // first: it sets the saved language before anything is drawn
import { CATEGORIES, type Category, type TbilisiEvent } from '../data/events.ts';
import { googleCalendarUrl } from '../lib/calendar.ts';
import { flush, setList, track, trackLinks } from '../lib/analytics.ts';
import { watchImpression } from './impressions.ts';
import { dayKey } from '../lib/days.ts';
import {
  activeCount, applyParams, chipsOf, dropChip, emptyFilters, facetCount, fromParsed, GROUP_OF_KIND, resolveAuto, run, runRelaxed,
  sectionsOf, toggle, toParams, toQuery, withDate, type Filters, type Group,
} from '../lib/filters.ts';
import { parseQuery, type ParsedQuery, type SearchResult } from '../lib/search.ts';
import { parseStructuredQuery, toParsedQuery, type StructuredQuery } from '../../worker/structured-query.ts';
import { SHOWN, upcoming } from '../lib/similar.ts';
import { factLines } from '../lib/facts.ts';
import { bookingLabel, cardMeta, dayLabel, priceLabel, startLabel, timeLabel } from '../lib/format.ts';
import { districtLabel, dtf, t, tn } from '../lib/i18n.ts';
import { didYouMean } from '../lib/didyoumean.ts';
import { forget, MIN_PICKS, PICKS, pickForYou, readHistory, remember } from '../lib/foryou.ts';
import { parseSimilar, withSimilar } from '../lib/semantic.ts';
import { acceptPhrase, acceptPlace, suggestEvents, suggestPhrases, suggestPlaces, type PhraseSuggestion, type PlaceSuggestion } from '../lib/suggest.ts';

// The page embeds the events it was built from. Fixtures run on a fixed clock; live data on the visitor's.
const feed = JSON.parse(document.getElementById('feed-data')!.textContent!) as {
  now: string;
  live: boolean;
  events: TbilisiEvent[];
  extras: Record<string, { img?: string; alt?: string; booking?: { kind: 'tickets' | 'booking' | 'registration'; url: string }; similar?: string[] }>;
};
const EVENTS = feed.events;
const byId = new Map(EVENTS.map((e) => [e.id, e]));
const now = feed.live ? new Date() : new Date(feed.now);
const $ = <T extends Element>(selector: string) => document.querySelector<T>(selector)!;
const $$ = <T extends Element>(selector: string) => [...document.querySelectorAll<T>(selector)];

const input = $<HTMLInputElement>('#q');
const list = $<HTMLUListElement>('#suggestions');
const status = $<HTMLElement>('#suggest-status');
const listEl = $<HTMLElement>('#list');
const moreBtn = $<HTMLButtonElement>('#more');
const emptyEl = $<HTMLElement>('#empty');
const fixEl = $<HTMLButtonElement>('#empty-fix');
const notice = $<HTMLElement>('.notice');
const summary = $<HTMLElement>('#summary');
const chipsEl = $<HTMLElement>('#chips');
const filtersEl = $<HTMLElement>('#filters');
const previewEl = $<HTMLElement>('#preview');
const appEl = $<HTMLElement>('.app');
const featEl = document.querySelector<HTMLElement>('.feat');
const scrim = $<HTMLElement>('#scrim');
const rows = new Map($$<HTMLElement>('.row').map((el) => [el.dataset.id!, el] as const));

const coarsePointer = matchMedia('(pointer: coarse)');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const narrow = matchMedia('(max-width: 1039px)');
const dayFormat = () => dtf({ weekday: 'short', day: 'numeric', month: 'short' });
const PAGE = 20;

// --- State ------------------------------------------------------------------

let filters: Filters = emptyFilters();
/** True once an option or chip was clicked: the filters then go into the URL, not only the text. */
let clicked = false;
let query: ParsedQuery = parseQuery('', now);
let effective: Filters = filters;
let lastResults: SearchResult[] = [];
let relaxed = false;
let loosened = false;
/** Filter groups given up because nothing matched them all. */
let dropped: Group[] = [];
let limit = PAGE;
/** All-day sections the visitor opened; the rest stay folded under the timed events. */
const unfolded = new Set<string>();
/** A folded section this small is shown anyway. */
const FOLD_OVER = 3;
let selected: string | null = null;

// Pressing Enter (or opening a link with a search in it) asks the Search Worker what the phrase
// means: Gemini's filters, which then replace the typed-text parser until the text is edited, and
// how close each event is in meaning. Without PUBLIC_SEARCH_API the box is rule-based only.
const SEARCH_API: string | undefined = import.meta.env.PUBLIC_SEARCH_API || undefined;
let ai: { raw: string; query: StructuredQuery | null; similar: [string, number][] } | null = null;
let askToken = 0;
let asking: AbortController | null = null;

function setAsking(on: boolean) {
  input.closest('form')?.toggleAttribute('aria-busy', on);
  document.body.classList.toggle('is-asking', on);
}

async function askAi() {
  const raw = input.value.trim();
  if (!SEARCH_API || !raw || ai?.raw === raw) return;
  asking?.abort();
  const mine = ++askToken;
  asking = new AbortController();
  setAsking(true);
  try {
    const res = await fetch(SEARCH_API, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ q: raw }),
      signal: AbortSignal.any([asking.signal, AbortSignal.timeout(4000)]),
    });
    if (!res.ok) return;
    const body = (await res.json()) as { source?: string; structured?: unknown; similar?: unknown };
    const structured = body.source === 'gemini' ? parseStructuredQuery(body.structured) : null;
    const similar = parseSimilar(body.similar);
    // Ignore an answer for text that has changed meanwhile.
    if (mine !== askToken || input.value.trim() !== raw || (!structured && !similar.length)) return;
    ai = { raw, query: structured, similar };
    limit = PAGE;
    reread();
  } catch {
    // Offline, slow or blocked: the rule-based results already on screen stand.
  } finally {
    if (mine === askToken) setAsking(false);
  }
}

function cancelAi() {
  askToken++;
  asking?.abort();
  ai = null;
  setAsking(false);
}

/** What the text means: by the rules, or by the Worker's answer for exactly this text. */
function read(raw: string): ParsedQuery {
  const rules = parseQuery(raw, now);
  if (!ai) return rules;
  const parsed = ai.query ? toParsedQuery(raw, ai.query, now) : rules;
  return withSimilar(parsed, rules, ai.similar, (id) => byId.has(id));
}

/** Reads the same text again (a new answer or language), keeping the filters that were clicked. */
function reread() {
  const clickedFilters = clicked ? new URLSearchParams(toParams({ ...effective, when: filters.when })) : null;
  query = read(input.value);
  filters = fromParsed(query, now);
  if (clickedFilters) filters = applyParams(filters, clickedFilters);
  render();
}

/** The text changed: read it into the filters afresh, dropping what was clicked. */
function update({ keepFilters = false } = {}) {
  const raw = input.value;
  if (ai && ai.raw !== raw.trim()) ai = null;
  query = read(raw);
  if (!keepFilters) {
    filters = fromParsed(query, now);
    clicked = false;
  }
  limit = PAGE;
  render();
  clearTimeout(searchTimer);
  if (raw.trim()) searchTimer = setTimeout(() => noteSearch('pause'), SEARCH_PAUSE_MS);
  else noted = '';
}

/**
 * The language changed: read the text and the clicked filters in again, so their labels (chips,
 * dates) come out in the new language, then redraw the list and the preview.
 */
function relabel() {
  closeSuggestions();
  forYouEl.hidden = true; // so `render` draws it again, in the new language
  reread();
  if (selected && (appEl.hasAttribute('data-pv') || previewEl.hasAttribute('data-open'))) select(selected, { open: false });
}

/** A filter was clicked: change the filters, leave the text. */
function change(next: Filters) {
  // Options are toggled on the resolved filters; a day nobody chose stays unchosen.
  filters = filters.when === 'auto' && next.when === effective.when ? { ...next, when: 'auto' } : next;
  clicked = true;
  limit = PAGE;
  render();
}

// --- Analytics ------------------------------------------------------------------

/** A search counts as made on Enter, on opening a result, or once the text rests this long. */
const SEARCH_PAUSE_MS = 2000;
let searchTimer: ReturnType<typeof setTimeout> | undefined;
/** The text of the last search sent, so one search is sent once. */
let noted = '';

function noteSearch(trigger: 'enter' | 'pause' | 'open') {
  clearTimeout(searchTimer);
  const raw = input.value.trim();
  if (raw === noted) return;
  noted = raw;
  if (!raw) return;
  track('search', {
    query: raw,
    trigger,
    results: lastResults.length,
    // True when nothing matched everything asked for: `results` are then near misses.
    partial: relaxed,
    dropped,
    reading: ai?.query ? 'gemini' : 'rules',
    by_meaning: effective.similar !== undefined,
  });
}

/** A list counts as shown once it has stayed this long, so typing doesn't record every letter. */
const LIST_SETTLE_MS = 1500;
let listTimer: ReturnType<typeof setTimeout> | undefined;
/** The last list recorded, so redrawing the same one is not a second showing. */
let listSeen = '';
/** Ties a click to the list it was made on. */
let listId = '';

/** Records what is on offer, clicked or not: the other half of the training data. */
function noteList() {
  clearTimeout(listTimer);
  listTimer = undefined;
  const ids = (selector: string, key: 'id' | 'event' | 'pick') =>
    [...document.querySelectorAll<HTMLElement>(selector)].map((el) => el.dataset[key]!);
  const list = {
    shown: [...listEl.querySelectorAll<HTMLElement>('.row:not([hidden])')].map((el) => el.dataset.id!),
    featured: featEl && !featEl.hidden ? ids('[data-event].fcard-link', 'event') : [],
    foryou: forYouEl.hidden ? [] : ids('#foryou [data-pick]', 'pick'),
    filters: new URLSearchParams(toParams(effective)).toString(),
    query: input.value.trim() || undefined,
  };
  const signature = JSON.stringify(list);
  if (signature === listSeen) return sendImpressions();
  listSeen = signature;
  listId = Date.now().toString(36);
  setList(listId);
  track('list_shown', { ...list, list_id: listId, results: lastResults.length, partial: relaxed, by_meaning: effective.similar !== undefined });
  sendImpressions();
}

/** Impressions waiting for the list they were made on to settle, so they can name it. */
let impressions: Record<string, unknown>[] = [];

function sendImpressions() {
  // Until the timer fires, `listId` is still the list before this one.
  for (const props of impressions) track('event_impression', { ...props, list_id: listTimer ? undefined : listId || undefined });
  impressions = [];
}

/** Records the event once it has been on screen for a second in the place `from`. */
function noteImpression(el: HTMLElement, id: string, from: string, props: () => Record<string, unknown>) {
  watchImpression(el, `${from}:${id}`, () => {
    impressions.push({ event_id: id, from, ...props() });
    if (!listTimer) sendImpressions();
  });
}

// Leaving before the list settled: what was seen still counts.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'hidden' || impressions.length === 0) return;
  sendImpressions();
  flush();
});

/** Where an event stands in the list as shown, from 1; undefined if it isn't in it. */
function positionOf(id: string): number | undefined {
  const i = [...listEl.querySelectorAll<HTMLElement>('.row:not([hidden])')].findIndex((row) => row.dataset.id === id);
  return i < 0 ? undefined : i + 1;
}

/** An event's place in the featured strip, from 1. */
function featuredPosition(id: string): number | undefined {
  const i = $$<HTMLElement>('.fcard-link[data-event]').findIndex((link) => link.dataset.event === id);
  return i < 0 ? undefined : i + 1;
}

// --- Rendering ----------------------------------------------------------------

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Shows the time of the session a filter matched on a row, or puts back the event's own next start. */
function setRowTime(row: HTMLElement, at: string | undefined) {
  const el = row.querySelector<HTMLTimeElement>('time.t');
  if (!el) return;
  el.dataset.orig ??= el.getAttribute('datetime') ?? '';
  const iso = at ?? el.dataset.orig;
  if (!iso || el.getAttribute('datetime') === iso) return;
  el.setAttribute('datetime', iso);
  const day = el.querySelector<HTMLElement>('[data-iso]');
  if (day) {
    day.dataset.iso = iso;
    day.textContent = `${dayLabel(iso)}, `;
  }
  // The time of day is the text after the hidden day name.
  el.lastChild!.textContent = startLabel({ start: iso } as TbilisiEvent);
}

/** The first day the date filter shows. */
const firstDay = () => toQuery(effective, now).range?.from ?? now;

function render() {
  effective = resolveAuto(EVENTS, filters, now);
  const outcome = runRelaxed(EVENTS, effective, now);
  lastResults = outcome.results;
  dropped = outcome.dropped.map((k) => GROUP_OF_KIND[k]);
  relaxed = outcome.relaxed || outcome.loosened || dropped.length > 0;
  loosened = outcome.loosened;
  const events = lastResults.map((r) => r.event);
  // With a date or time filter on, an event is listed at the session that matched, not its next one.
  const matched = new Map(lastResults.filter((r) => r.at).map((r) => [r.event.id, r.at!]));
  const listed = events.map((e) => (matched.has(e.id) ? { ...e, start: matched.get(e.id)! } : e));
  const byRelevance = effective.terms.length > 0 || effective.similar !== undefined;

  // Sections, and the rows that fit under "show more".
  const sections = byRelevance
    ? [{ key: 'best', label: relaxed ? t('list.partial') : t('list.best'), ids: events.map((e) => e.id), total: events.length }]
    : sectionsOf(listed, now, firstDay());
  $$('.bh').forEach((h) => h.remove());
  const shown = new Set<string>();
  let room = limit;
  let listable = 0;
  for (const section of sections) {
    const folds = 'ongoing' in section && section.ongoing && sections.length > 1 && section.total > FOLD_OVER;
    const open = !folds || unfolded.has(section.key);
    if (open) listable += section.total;
    if (room <= 0) continue;
    const ids = open ? section.ids.slice(0, room) : [];
    room -= ids.length;
    const h = document.createElement('h2');
    h.className = 'bh';
    const inner = `<span>${esc(section.label)}</span><span>${section.total}</span>`;
    h.innerHTML = folds ? `<button type="button" aria-expanded="${open}" data-fold-key="${esc(section.key)}">${inner}</button>` : inner;
    listEl.append(h);
    for (const id of ids) {
      shown.add(id);
      const row = rows.get(id)!;
      setRowTime(row, matched.get(id));
      listEl.append(row);
    }
  }
  for (const [id, el] of rows) el.hidden = !shown.has(id);

  // Panel: pressed state and counts.
  const state: Record<string, (v: string) => boolean> = {
    when: (v) => effective.when === v,
    time: (v) => effective.time === v,
    price: (v) => effective.price === v,
    cat: (v) => effective.categories.includes(v as Category),
    district: (v) => effective.districts.includes(v as never),
  };
  for (const b of $$<HTMLButtonElement>('.opt[data-k]')) {
    const group = b.dataset.k as Exclude<Group, 'text'>;
    const value = b.dataset.v!;
    const active = state[group]!(value);
    const n = facetCount(EVENTS, effective, group, value, now);
    b.setAttribute('aria-pressed', String(active));
    b.querySelector('i')!.textContent = String(n);
    b.toggleAttribute('data-empty', n === 0 && !active);
    // An option with only a couple of events (often "Free") goes after the useful ones, not first.
    if (group === 'price') b.dataset.few = n > 0 && n < 3 && !active ? '1' : '';
  }
  for (const group of $$<HTMLElement>('.grp')) {
    const few = [...group.querySelectorAll<HTMLElement>('.opt[data-few="1"]')];
    for (const b of few) group.append(b);
  }
  // A collapsed group opens by itself when one of its options is on.
  for (const d of $$<HTMLDetailsElement>('details.fold')) {
    if (d.querySelector('.opt[aria-pressed="true"]')) d.open = true;
  }
  // The picks only help when nothing narrower is asked for: any date, no search words.
  const browsing = isBrowsing();
  if (featEl) featEl.hidden = !browsing;
  // Drawn again on coming back to browsing, so it takes in what was opened meanwhile.
  if (browsing && forYouEl.hidden) renderForYou();
  else if (!browsing) forYouEl.hidden = true;
  $<HTMLElement>('.pick').toggleAttribute('data-on', effective.when === 'custom');
  $<HTMLElement>('.pick-text').textContent = effective.when === 'custom' ? effective.whenLabel ?? t('chip.dates') : t('filters.pick');

  renderStrip();
  renderChips();
  $('#when-title').textContent = whenTitle();
  const total = events.length;
  summary.textContent = `${tn('list.count', total)}${byRelevance ? t('list.bestFirst') : ''}`;
  $('#apply').textContent = total ? tn('filters.showN', total) : t('filters.none');
  const n = activeCount(filters);
  const badge = $<HTMLElement>('#fcount');
  badge.hidden = n === 0;
  badge.textContent = String(n);
  notice.hidden = !relaxed;
  if (relaxed) {
    // Name what was left out, by the chip labels the user can see above the list.
    const left = chipsOf(effective, { cat: (c) => CATEGORIES[c].label })
      .filter((c) => dropped.includes(c.group))
      .map((c) => c.label);
    notice.textContent = left.length
      ? t('notice.dropped', { list: left.join(', ') })
      : loosened
        ? t('notice.loose')
        : t('notice.some');
  }
  emptyEl.hidden = total > 0;
  const fix = total === 0 || relaxed ? didYouMean(EVENTS, input.value, effective.terms.map((x) => x.word)) : null;
  fixEl.hidden = !fix;
  if (fix) {
    fixEl.dataset.text = fix;
    fixEl.textContent = t('list.didYouMean', { text: fix });
  }
  moreBtn.hidden = listable <= limit;
  moreBtn.textContent = t('list.more', { n: Math.min(PAGE, listable - limit) });

  if (selected && !byId.has(selected)) selected = null;
  // The preview column appears when an event is chosen; it goes away if that event leaves the list.
  if (selected && !lastResults.some((r) => r.event.id === selected) && !narrow.matches) closePreview({ refocus: false });
  else markSelected();
  syncUrl();
  // Seen on the list before this one, which never settled: they name no list, not the next one.
  sendImpressions();
  clearTimeout(listTimer);
  listTimer = setTimeout(noteList, LIST_SETTLE_MS);
}

/** Nothing narrower is asked for than the day the page opens on, or any date. */
function isBrowsing() {
  return (filters.when === 'auto' || effective.when === 'any') && effective.terms.length === 0 && effective.similar === undefined;
}

/** The list's heading: which days it shows, as in "Today, Saturday 12 December". */
function whenTitle(): string {
  const long = dtf({ weekday: 'long', day: 'numeric', month: 'long' });
  // "Today" lasts until 05:00 the next morning.
  const today = now.getTime() - 5 * 3_600_000;
  if (effective.when === 'today') return `${t('day.today')}, ${long.format(new Date(today))}`;
  if (effective.when === 'tomorrow') return `${t('day.tomorrow')}, ${long.format(new Date(today + DAY_MS))}`;
  if (effective.when === 'weekend') return t('when.weekend');
  if (effective.when === 'custom') return effective.whenLabel ?? t('chip.dates');
  return t('list.all');
}

/**
 * "Picked for you", from what this browser has opened. Not redrawn while it is in use, so a card
 * doesn't vanish from under the finger that opened it.
 */
const forYouEl = $<HTMLElement>('#foryou');
function renderForYou() {
  // Only events with a picture: a row of drawn tiles reads as broken.
  const picks = pickForYou(readHistory(), byId, (id) => feed.extras[id]?.similar, now, PICKS * 4)
    .filter((e) => feed.extras[e.id]?.img)
    .slice(0, PICKS);
  forYouEl.hidden = picks.length < MIN_PICKS;
  if (forYouEl.hidden) return;
  forYouEl.querySelector('ul')!.replaceChildren(
    ...picks.map((e) => {
      const li = document.createElement('li');
      li.className = 'fcard';
      // The row's colour and drawn tile, with the large picture over them.
      const thumb = rows.get(e.id)!.querySelector<HTMLElement>('.im')!;
      li.style.background = thumb.style.background;
      const tile = thumb.querySelector('.tile');
      if (tile) li.append(tile.cloneNode(true));
      const img = feed.extras[e.id]?.img;
      li.insertAdjacentHTML(
        'beforeend',
        `<img class="fcard-img" src="${esc(img!)}" alt="" loading="lazy" referrerpolicy="no-referrer">
        <a class="fcard-link" href="/events/${esc(e.id)}" data-pick="${esc(e.id)}"><b>${esc(e.title)}</b><small>${esc([cardMeta(e, e.venue), priceLabel(e)].filter(Boolean).join(' · '))}</small></a>`,
      );
      // A picture that fails to load leaves the drawn tile, not a broken image.
      li.querySelector('img')!.addEventListener('error', (e) => (e.target as HTMLElement).remove());
      noteImpression(li, e.id, 'foryou', () => ({ position: picks.indexOf(e) + 1 }));
      return li;
    }),
  );
}
forYouEl.addEventListener('click', (e) => {
  const link = (e.target as HTMLElement).closest<HTMLElement>('[data-pick]');
  if (!link || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  select(link.dataset.pick!, { from: 'foryou' });
});
$<HTMLButtonElement>('#foryou-clear').addEventListener('click', () => {
  forget();
  forYouEl.hidden = true;
  input.focus({ preventScroll: true });
});

/** Desktop day strip: the next 14 days, each with how many events it would show with the other filters kept. */
const stripEl = $<HTMLElement>('#strip');
const DAY_MS = 86_400_000;
function renderStrip() {
  // The first day is the one that is still "today" until 05:00 (see days.ts); Tbilisi is UTC+4.
  const first = new Date(now.getTime() - 5 * 3_600_000 + 4 * 3_600_000);
  stripEl.replaceChildren(
    ...Array.from({ length: 14 }, (_, i) => {
      const d = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), first.getUTCDate() + i));
      const iso = d.toISOString().slice(0, 10);
      const noon = new Date(d.getTime() + 8 * 3_600_000); // 12:00 in Tbilisi
      const probe = withDate(effective, iso, now);
      const n = run(EVENTS, probe, now).results.length;
      const on =
        (effective.when === 'today' && i === 0) ||
        (effective.when === 'tomorrow' && i === 1) ||
        (effective.when === 'custom' && effective.range?.from.getTime() === probe.range?.from.getTime());
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sd';
      b.dataset.day = iso;
      b.setAttribute('aria-pressed', String(on));
      b.toggleAttribute('data-empty', n === 0 && !on);
      b.setAttribute('aria-label', `${dtf({ weekday: 'long', day: 'numeric', month: 'long' }).format(noon)}: ${tn('list.count', n)}`);
      b.innerHTML = `<span>${esc(dtf({ weekday: 'short' }).format(noon))}</span><b>${esc(dtf({ day: 'numeric' }).format(noon))}</b><i>${n}</i>`;
      return b;
    }),
  );
}
stripEl.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('.sd');
  if (!b || b.hasAttribute('data-empty')) return;
  if (b.getAttribute('aria-pressed') === 'true') change({ ...effective, when: 'any', range: undefined, whenLabel: undefined });
  else change(withDate(effective, b.dataset.day!, now));
});

function renderChips() {
  // The day the page opens on is named by the heading; it needs no chip to take off.
  const chips = chipsOf(effective, { cat: (c) => CATEGORIES[c].label }).filter((c) => !(c.group === 'when' && filters.when === 'auto'));
  // On phones the day's chip is hidden (the day row is its control), so it doesn't count here.
  $<HTMLElement>('#chips-clear').hidden = !chips.some((c) => c.group !== 'when' || !narrow.matches);
  chipsEl.replaceChildren(
    ...chips.map((chip) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'fchip';
      b.dataset.group = chip.group;
      b.textContent = `${chip.label} ×`;
      b.setAttribute('aria-label', t('chip.remove', { label: chip.label }));
      b.addEventListener('click', () => {
        if (chip.group === 'text') {
          input.value = '';
          cancelAi();
          update();
        } else change(dropChip(effective, chip));
      });
      return b;
    }),
  );
}

function syncUrl() {
  const url = new URL(location.href);
  const keep = ['q', 'when', 'time', 'price', 'cat', 'district', 'page', 'filters'];
  keep.forEach((k) => url.searchParams.delete(k));
  if (input.value.trim() !== '') url.searchParams.set('q', input.value);
  if (clicked) for (const [k, v] of Object.entries(toParams({ ...effective, when: filters.when }))) url.searchParams.set(k, v);
  url.hash = '';
  // How far the list was opened, so coming back to this page finds the same rows.
  history.replaceState({ limit, unfolded: [...unfolded] }, '', url);
}

// --- Preview ------------------------------------------------------------------

function markSelected() {
  rows.forEach((el, id) => el.toggleAttribute('data-selected', id === selected));
}

/** The preview's "Similar events" block: those not over yet. */
function similarHtml(ids: string[] = []): string {
  const found = ids.flatMap((id) => {
    const e = byId.get(id);
    return (e && upcoming(e, now)) || [];
  });
  if (found.length === 0) return '';
  const items = found
    .slice(0, SHOWN)
    .map((e) => `<li><a href="/events/${esc(e.id)}" data-similar="${esc(e.id)}"><b>${esc(e.title)}</b><span>${esc(cardMeta(e, e.venue))}</span></a></li>`);
  return `<section class="similar"><h3>${esc(t('pv.similar'))}</h3><ul>${items.join('')}</ul></section>`;
}

/** The booking button's words, with the price when it is an amount. */
function bookingText(booking: Parameters<typeof bookingLabel>[0], priceGel: number | null): string {
  const { key, site } = bookingLabel(booking, priceGel);
  return [t(key, site ? { site } : undefined), priceGel ? `₾${priceGel}` : ''].filter(Boolean).join(' · ');
}

/** `from` says where an opened event was clicked, for analytics. */
function select(id: string, { open = true, from = 'list' } = {}) {
  const found = byId.get(id);
  if (!found) return;
  // With a date filter on, the list shows the session that matched, so the preview does too.
  const at = lastResults.find((r) => r.event.id === id)?.at;
  const e = at ? { ...found, start: at, end: undefined } : found;
  if (open) {
    remember(id, feed.extras[id]?.similar);
    if (input.value.trim()) noteSearch('open');
    // A quick click can beat the timer: the list it was made on goes first.
    noteList();
    track('event_opened', {
      event_id: id,
      title: e.title,
      from,
      list_id: listId,
      ...(from === 'featured' && { position: featuredPosition(id) }),
      ...(from === 'similar' && { of: selected }),
      ...(from === 'list' && { position: positionOf(id), results: lastResults.length, query: input.value.trim() || undefined }),
    });
  }
  selected = id;
  markSelected();
  let x = feed.extras[id] ?? {};
  const own = e.sessionUrls?.[e.start];
  if (own && x.booking) x = { ...x, booking: { ...x.booking, url: own } };
  const start = new Date(e.start);
  const today = dayKey(now) === dayKey(start);
  const long = Boolean(e.end) && Date.parse(e.end!) - start.getTime() > 86_400_000 && !e.allDay;
  const when = long ? t('pv.nowOn', { range: timeLabel(e).toLowerCase() }) : e.allDay ? `${today ? t('day.today') : dayFormat().format(start)}, ${timeLabel(e).toLowerCase()}` : `${today ? t('day.today') : dayFormat().format(start)} ${startLabel(e)}`;
  const more = e.moreStarts?.length ?? 0;
  const cats = e.categories.map((c) => CATEGORIES[c].label).join(', ');
  const place = [e.venue, e.district && districtLabel(e.district)].filter(Boolean).join(', ');
  const price = priceLabel(e);
  const hash = [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0);
  const gcal = googleCalendarUrl({ ...e, booking: x.booking });
  $('#pv-body').innerHTML = `
    <div class="img" style="background: var(--g${(hash % 6) + 1})">${x.img ? `<img src="${esc(x.img)}" alt="${esc(x.alt ?? '')}" referrerpolicy="no-referrer">` : ''}</div>
    <h2 id="pv-title" tabindex="-1">${esc(e.title)}</h2>${e.titleKa ? `<p class="ka" lang="ka">${esc(e.titleKa)}</p>` : ''}
    <dl><dt>${esc(t('pv.when'))}</dt><dd>${esc(when)}${more ? esc(tn('pv.more', more)) : ''}</dd>
    <dt>${esc(t('pv.where'))}</dt><dd>${esc(place)}<br><a class="map" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${e.venue} Tbilisi`)}" data-track="map_clicked" data-from="preview" data-section="preview" data-ev="${esc(id)}" target="_blank" rel="noopener">${esc(t('pv.map'))} ↗<span class="visually-hidden"> ${esc(t('newTabShort'))}</span></a></dd>
    ${cats ? `<dt>${esc(t('pv.type'))}</dt><dd>${esc(cats)}</dd>` : ''}<dt>${esc(t('pv.price'))}</dt><dd>${esc(price || t('pv.notListed'))}</dd></dl>
    ${e.description ? `<p class="pv-desc">${esc(factLines(e.description))}</p>` : ''}
    ${x.booking ? `<a class="cta" href="${esc(x.booking.url)}" data-track="booking_clicked" data-kind="${x.booking.kind}" data-from="preview" data-section="preview" data-ev="${esc(id)}" target="_blank" rel="noopener">${esc(bookingText(x.booking, e.priceGel))} ↗<span class="visually-hidden"> ${esc(t('newTabShort'))}</span></a>` : `<span class="cta ghost">${esc(t(e.priceGel === 0 ? 'book.free' : 'book.paid'))}</span>`}
    <details class="pv-cal"><summary>${esc(t('cal.add'))} ▾</summary><a href="${esc(gcal)}" data-track="calendar_clicked" data-kind="google" data-from="preview" data-section="preview" data-ev="${esc(id)}" target="_blank" rel="noopener">${esc(t('cal.google'))}</a><a href="/calendar/${esc(id)}.ics" data-track="calendar_clicked" data-kind="ics" data-from="preview" data-section="preview" data-ev="${esc(id)}" download="${esc(id)}.ics">${esc(t('cal.ics'))}</a></details>
    <a class="pv-page" href="/events/${esc(id)}">${esc(t('pv.page'))}</a>
    ${similarHtml(x.similar)}`;
  [...previewEl.querySelectorAll<HTMLElement>('[data-similar]')].forEach((link, i) => noteImpression(link, link.dataset.similar!, 'similar', () => ({ of: id, position: i + 1 })));
  if (!narrow.matches) appEl.setAttribute('data-pv', '');
  if (open && narrow.matches) {
    previewEl.setAttribute('data-open', '');
    previewEl.setAttribute('role', 'dialog');
    previewEl.setAttribute('aria-modal', 'true');
    previewEl.setAttribute('aria-labelledby', 'pv-title');
    previewEl.scrollTop = 0;
    document.body.style.overflow = 'hidden';
    $<HTMLElement>('#preview .back').focus();
  }
}

function closePreview({ refocus = true } = {}) {
  const wide = !narrow.matches;
  appEl.removeAttribute('data-pv');
  previewEl.removeAttribute('data-open');
  previewEl.removeAttribute('role');
  previewEl.removeAttribute('aria-modal');
  document.body.style.overflow = '';
  const was = selected;
  if (wide) {
    selected = null;
    markSelected();
  }
  if (was && refocus) rows.get(was)?.querySelector<HTMLElement>('.rl')?.focus({ preventScroll: true });
  // A first pick can appear once something has been looked at.
  if (forYouEl.hidden && effective.when === 'any' && effective.terms.length === 0 && effective.similar === undefined) renderForYou();
}

// --- Filter sheet (phones) --------------------------------------------------------

let sheetOpener: HTMLElement | null = null;

function openSheet(from: HTMLElement) {
  sheetOpener = from;
  filtersEl.setAttribute('data-open', '');
  filtersEl.setAttribute('role', 'dialog');
  filtersEl.setAttribute('aria-modal', 'true');
  scrim.hidden = false;
  document.body.style.overflow = 'hidden';
  $<HTMLElement>('#filters button.opt:not([data-empty])').focus();
}

function closeSheet() {
  filtersEl.removeAttribute('data-open');
  filtersEl.removeAttribute('role');
  filtersEl.removeAttribute('aria-modal');
  scrim.hidden = true;
  document.body.style.overflow = '';
  sheetOpener?.focus();
}

/** Keeps Tab inside the open sheet or preview. */
function trapTab(e: KeyboardEvent, root: HTMLElement) {
  const items = [...root.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), input, summary')].filter((el) => el.offsetParent !== null);
  if (items.length === 0) return;
  const first = items[0]!;
  const last = items[items.length - 1]!;
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

/** Shows an event in the list and the preview, clearing a search or filter that hides it. */
function goToCard(id: string) {
  if (!lastResults.some((r) => r.event.id === id)) {
    input.value = '';
    cancelAi();
    filters = { ...emptyFilters(), when: 'any' };
    clicked = true;
    update({ keepFilters: true });
  }
  if (!lastResults.some((r) => r.event.id === id)) return;
  if (rows.get(id)!.hidden) {
    // Past "show more", or in a folded section: open the list down to it.
    for (const s of sectionsOf(lastResults.map((r) => r.event), now, firstDay())) if (s.ids.includes(id)) unfolded.add(s.key);
    limit = lastResults.length;
    render();
  }
  select(id, { open: false });
  const row = rows.get(id)!;
  row.scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth', block: 'center' });
  row.classList.remove('flash');
  void row.offsetWidth; // restart the animation
  row.classList.add('flash');
}

// --- Suggestions ------------------------------------------------------------------

type Option =
  | { type: 'phrase'; suggestion: PhraseSuggestion }
  | { type: 'place'; place: PlaceSuggestion }
  | { type: 'event'; event: TbilisiEvent };
let options: Option[] = [];
let active = -1;

function closeSuggestions() {
  list.hidden = true;
  list.replaceChildren();
  options = [];
  active = -1;
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('aria-activedescendant');
}

function openSuggestions() {
  const caret = input.selectionStart ?? input.value.length;
  const phrases = suggestPhrases(input.value, caret, now);
  const places = suggestPlaces(input.value, caret, EVENTS);
  const events = suggestEvents(input.value, caret, lastResults);
  options = [
    ...phrases.map((suggestion): Option => ({ type: 'phrase', suggestion })),
    ...places.map((place): Option => ({ type: 'place', place })),
    ...events.map((event): Option => ({ type: 'event', event })),
  ];
  active = -1;
  if (options.length === 0) {
    closeSuggestions();
    status.textContent = '';
    return;
  }
  renderSuggestions();
  status.textContent = tn('search.count', options.length);
}

function optionElement(option: Option, i: number): HTMLLIElement {
  const li = document.createElement('li');
  li.id = `suggestion-${i}`;
  li.className = 'suggestion';
  li.setAttribute('role', 'option');
  li.setAttribute('aria-selected', String(i === active));
  li.dataset.type = option.type;

  const main = document.createElement('span');
  main.className = 'suggestion-text';
  const hint = document.createElement('span');
  hint.className = 'suggestion-hint';

  if (option.type === 'phrase') {
    const { text, typed } = option.suggestion;
    const done = document.createElement('span');
    done.textContent = text.slice(0, typed);
    const rest = document.createElement('strong');
    rest.textContent = text.slice(typed);
    main.append(done, rest);
    hint.textContent = option.suggestion.hint;
  } else if (option.type === 'place') {
    main.textContent = option.place.venue;
    hint.textContent = t('search.placeHint');
  } else {
    main.textContent = option.event.title;
    hint.textContent = t('search.eventHint', { date: dayFormat().format(new Date(option.event.start)) });
  }
  li.append(main, hint);
  // pointerdown + preventDefault keeps focus (and the phone keyboard) on the input.
  li.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    choose(i);
  });
  return li;
}

function renderSuggestions() {
  const items = options.map(optionElement);
  // A heading before each group after the phrases, last group first so the indexes stay right.
  for (const [type, label] of [['event', 'search.events'], ['place', 'search.places']] as const) {
    const first = options.findIndex((o) => o.type === type);
    if (first <= 0) continue;
    const sep = document.createElement('li');
    sep.className = 'suggestion-group';
    sep.setAttribute('role', 'presentation');
    sep.textContent = t(label);
    items.splice(first, 0, sep);
  }
  list.replaceChildren(...items);
  list.hidden = false;
  input.setAttribute('aria-expanded', 'true');
  setActive(active);
}

function setActive(i: number) {
  active = i;
  list.querySelectorAll('[role="option"]').forEach((el) => {
    el.setAttribute('aria-selected', String(el.id === `suggestion-${i}`));
  });
  if (i >= 0) {
    input.setAttribute('aria-activedescendant', `suggestion-${i}`);
    document.getElementById(`suggestion-${i}`)?.scrollIntoView({ block: 'nearest' });
  } else {
    input.removeAttribute('aria-activedescendant');
  }
}

function choose(i: number) {
  const option = options[i];
  if (!option) return;
  if (option.type === 'phrase') {
    const { value, caret } = acceptPhrase(input.value, option.suggestion);
    input.value = value;
    input.setSelectionRange(caret, caret);
    update();
    closeSuggestions();
  } else if (option.type === 'place') {
    const { value, caret } = acceptPlace(input.value, option.place);
    input.value = value;
    input.setSelectionRange(caret, caret);
    update();
    closeSuggestions();
  } else {
    closeSuggestions();
    input.blur();
    track('suggestion_picked', { event_id: option.event.id, query: input.value.trim() });
    // The text was the way to this event, not a search of its own.
    clearTimeout(searchTimer);
    remember(option.event.id, feed.extras[option.event.id]?.similar);
    goToCard(option.event.id);
  }
}

// --- Wiring --------------------------------------------------------------------

input.addEventListener('input', () => {
  cancelAi();
  update();
  openSuggestions();
});
input.addEventListener('click', openSuggestions);
input.addEventListener('blur', closeSuggestions);

input.addEventListener('keydown', (e) => {
  const open = !list.hidden && options.length > 0;
  switch (e.key) {
    case 'ArrowDown':
      e.preventDefault();
      if (!open) openSuggestions();
      else setActive((active + 1) % options.length);
      break;
    case 'ArrowUp':
      if (!open) return;
      e.preventDefault();
      setActive(active <= 0 ? options.length - 1 : active - 1);
      break;
    case 'Enter':
      if (open && active >= 0) {
        e.preventDefault();
        choose(active);
      } else {
        closeSuggestions();
        const sent = input.value.trim();
        // Noted once the Worker has answered (or not), so the counts are those the visitor sees.
        clearTimeout(searchTimer);
        void askAi().then(() => {
          if (input.value.trim() === sent) noteSearch('enter');
        });
        // On phones, Enter ("Search" on the keyboard) puts the keyboard away to show results.
        if (coarsePointer.matches) input.blur();
      }
      break;
    case 'Tab':
      if (open && active >= 0) {
        e.preventDefault();
        choose(active);
      }
      break;
    case 'Escape':
      if (open) closeSuggestions();
      else {
        input.value = '';
        cancelAi();
        update();
      }
      break;
  }
});

document.addEventListener('keydown', (e) => {
  const target = e.target as HTMLElement;
  if (e.key === '/' && !['INPUT', 'TEXTAREA'].includes(target.tagName)) {
    e.preventDefault();
    input.focus();
  }
  if (e.key === 'Escape' && target !== input) {
    if (filtersEl.hasAttribute('data-open')) closeSheet();
    else if (previewEl.hasAttribute('data-open')) closePreview();
  }
  if (e.key === 'Tab') {
    if (filtersEl.hasAttribute('data-open')) trapTab(e, filtersEl);
    else if (previewEl.hasAttribute('data-open')) trapTab(e, previewEl);
  }
});

// The pills only show while the box has focus. A tap on a phone moves focus off the input before
// the click fires, which hides the row and drops the click, so act on pointerdown (and keep focus
// with preventDefault, like the suggestion list); click still serves the keyboard.
for (const button of $$<HTMLButtonElement>('.example')) {
  const pick = () => {
    input.value = button.dataset.q!;
    cancelAi();
    update();
    closeSuggestions();
  };
  button.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    pick();
  });
  button.addEventListener('click', (e) => {
    if (e.detail === 0) pick();
  });
}

for (const root of [filtersEl, $<HTMLElement>('.days'), $<HTMLElement>('.cats')]) {
  root.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.opt[data-k]');
    if (!b) return;
    change(toggle(effective, b.dataset.k as Exclude<Group, 'text'>, b.dataset.v!));
  });
}
$<HTMLInputElement>('#pick-date').addEventListener('change', (e) => {
  const v = (e.target as HTMLInputElement).value;
  if (v) change(withDate(effective, v, now));
});
const clearAll = () => {
  input.value = '';
  cancelAi();
  update();
};
$('#clear').addEventListener('click', clearAll);
$('#empty-clear').addEventListener('click', clearAll);
fixEl.addEventListener('click', () => {
  input.value = fixEl.dataset.text ?? input.value;
  cancelAi();
  update();
});
$('#empty-any').addEventListener('click', () => change({ ...effective, when: 'any', range: undefined }));
listEl.addEventListener('click', (e) => {
  const fold = (e.target as HTMLElement).closest<HTMLElement>('[data-fold-key]');
  if (!fold) return;
  const key = fold.dataset.foldKey!;
  if (!unfolded.delete(key)) unfolded.add(key);
  render();
  // The heading was drawn again; keep the keyboard on it.
  listEl.querySelector<HTMLElement>(`[data-fold-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
});
$('#chips-clear').addEventListener('click', clearAll);
moreBtn.addEventListener('click', () => {
  limit += PAGE;
  render();
});

// A similar event opens in the preview; the list and the search stay as they are.
previewEl.addEventListener('click', (e) => {
  const link = (e.target as HTMLElement).closest<HTMLElement>('[data-similar]');
  if (!link || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  select(link.dataset.similar!, { from: 'similar' });
  previewEl.scrollTop = 0;
  if (!narrow.matches) $<HTMLElement>('#pv-title').focus({ preventScroll: true });
});

listEl.addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  const row = t.closest<HTMLElement>('.row');
  if (!row) return;
  const link = t.closest('a');
  // Ctrl/Cmd/middle clicks on the title still open the event page.
  if (link && (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0)) return;
  e.preventDefault();
  select(row.dataset.id!);
});

for (const link of $$<HTMLAnchorElement>('.fcard-link')) {
  link.addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    select(link.dataset.event!, { from: 'featured' });
  });
}

for (const [id, row] of rows) noteImpression(row, id, 'list', () => ({ position: positionOf(id) }));
for (const link of $$<HTMLAnchorElement>('.fcard-link[data-event]')) {
  const id = link.dataset.event!;
  noteImpression(link.closest<HTMLElement>('.fcard')!, id, 'featured', () => ({ position: featuredPosition(id) }));
}

document.addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  const opener = t.closest<HTMLElement>('[data-open-filters]');
  if (opener) openSheet(opener);
  if (t.closest('[data-close-filters]') || t === scrim) closeSheet();
  if (t.closest('[data-close-preview]')) closePreview();
  if (t.closest('[data-open-tip]')) {
    scrollTo({ top: 0, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
    const tip = document.querySelector<HTMLDetailsElement>('.hdr-menu.tip');
    if (tip) {
      tip.open = true;
      tip.querySelector('summary')?.focus();
    }
  }
});

document.addEventListener('langchange', relabel);
trackLinks(document);
// Back may restore this page as it was, after another page has forgotten or replaced its list.
addEventListener('pageshow', (e) => {
  if (e.persisted) setList(listId);
});

// Leaving the phone layout (rotating, resizing) closes what was open on top of the page.
narrow.addEventListener('change', () => {
  if (!narrow.matches) {
    closeSheet();
    closePreview();
  }
  render();
});

// Start from the address: the text first, then any filters that were clicked.
const params = new URLSearchParams(location.search);
input.value = params.get('q') ?? '';
query = parseQuery(input.value, now);
filters = fromParsed(query, now);
if (['when', 'time', 'price', 'cat', 'district'].some((k) => params.has(k))) {
  filters = applyParams(filters, params);
  clicked = true;
}
const back = history.state as { limit?: number; unfolded?: string[] } | null;
limit = back?.limit ?? PAGE;
back?.unfolded?.forEach((key) => unfolded.add(key));
render();
// "Filters" in the bottom bar of another page.
if (params.has('filters') && narrow.matches) openSheet(document.querySelector<HTMLElement>('[data-open-filters]')!);
const linked = location.hash.startsWith('#event-') ? decodeURIComponent(location.hash.slice('#event-'.length)) : '';
if (linked) goToCard(linked);
// A shared search link gets the same reading as pressing Enter.
else void askAi();

// "Back to top" appears once the list is well below the fold.
const toTop = document.querySelector<HTMLButtonElement>('.to-top');
if (toTop) {
  const sync = () => (toTop.hidden = window.scrollY < window.innerHeight * 1.5);
  window.addEventListener('scroll', sync, { passive: true });
  toTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: reducedMotion.matches ? 'auto' : 'smooth' }));
  sync();
}
