/**
 * Client side of the page: runs the search as you type, shows and hides the server-rendered
 * cards, renders the "Understood" chips, and drives the suggestion list (ARIA combobox pattern).
 */
import type { TbilisiEvent } from '../data/events.ts';
import { parseQuery, removeChip, searchEvents, type Chip, type SearchResult } from '../lib/search.ts';
import { parseStructuredQuery, removeFromStructured, toParsedQuery, type StructuredQuery } from '../../worker/structured-query.ts';
import { dayHeading, dayKey } from '../lib/days.ts';
import { clampPage, pageCount, pageOf, pageRange, pageSizeFor, pageWindow } from '../lib/paginate.ts';
import { acceptPhrase, suggestEvents, suggestPhrases, type PhraseSuggestion } from '../lib/suggest.ts';

// The page embeds the events it was built from. Fixtures run on a fixed clock; live data on the visitor's.
const feed = JSON.parse(document.getElementById('feed-data')!.textContent!) as {
  now: string;
  live: boolean;
  events: TbilisiEvent[];
};
const EVENTS = feed.events;
const now = feed.live ? new Date() : new Date(feed.now);
const $ = <T extends Element>(selector: string) => document.querySelector<T>(selector)!;

const input = $<HTMLInputElement>('#q');
const grid = $<HTMLElement>('.grid');
const chipList = $<HTMLUListElement>('.chips');
const chipLabel = $<HTMLElement>('.understood-label');
const count = $<HTMLElement>('.count');
const resultsTitle = $<HTMLElement>('.results-title');
const sortNote = $<HTMLElement>('.results-sort');
const notice = $<HTMLElement>('.notice');
const empty = $<HTMLElement>('.empty');
const pager = $<HTMLElement>('.pager');
const pagerPages = $<HTMLElement>('.pager-pages');
const pagerStatus = $<HTMLElement>('.pager-status');
const pagerPrev = $<HTMLButtonElement>('.pager-prev');
const pagerNext = $<HTMLButtonElement>('.pager-next');
const resultsHeading = $<HTMLElement>('#results-heading');
const list = $<HTMLUListElement>('#suggestions');
const status = $<HTMLElement>('#suggest-status');
const cards = new Map([...grid.querySelectorAll<HTMLElement>('.card')].map((el) => [el.dataset.id!, el] as const));

const coarsePointer = matchMedia('(pointer: coarse)');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const dayFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tbilisi', weekday: 'short', day: 'numeric', month: 'short' });

// --- Search -----------------------------------------------------------------

let lastResults: SearchResult[] = [];
// The page of the list being shown: 10 events on a phone, 30 on a larger screen. A new search goes back to page 1.
let page = 1;
const phone = matchMedia('(max-width: 720px)');
let pageSize = pageSizeFor(phone.matches);

// Pressing Enter asks the Search Worker (Gemini) what the phrase means. Its answer then replaces
// the typed-text parser until the text is edited: the chips are the filters, and × drops one
// without asking again. Without PUBLIC_SEARCH_API the box is rule-based only.
const SEARCH_API: string | undefined = import.meta.env.PUBLIC_SEARCH_API || undefined;
let ai: { raw: string; query: StructuredQuery } | null = null;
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
    const body = (await res.json()) as { source?: string; structured?: unknown };
    const query = body.source === 'gemini' ? parseStructuredQuery(body.structured) : null;
    // Ignore an answer for text that has changed meanwhile.
    if (mine !== askToken || input.value.trim() !== raw || !query) return;
    ai = { raw, query };
    update();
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

function renderChip(chip: Chip): HTMLLIElement {
  const li = document.createElement('li');
  li.className = 'chip';
  li.dataset.kind = chip.kind;
  const text = document.createElement('span');
  text.textContent = chip.label;
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = '×';
  remove.setAttribute('aria-label', `Remove ${chip.label}`);
  remove.addEventListener('click', () => {
    if (ai) ai.query = removeFromStructured(ai.query, chip);
    else input.value = removeChip(input.value, chip);
    update();
    if (!coarsePointer.matches) input.focus();
  });
  li.append(text, remove);
  return li;
}

function update({ keepPage = false } = {}) {
  const raw = input.value;
  // The text changed some other way than typing (an example, Escape): the AI reading no longer applies.
  if (ai && ai.raw !== raw.trim()) ai = null;
  const query = ai ? toParsedQuery(raw, ai.query, now) : parseQuery(raw, now);
  const { results, relaxed } = searchEvents(EVENTS, query, now);
  lastResults = results;

  chipList.replaceChildren(...query.chips.map(renderChip));
  chipLabel.hidden = query.chips.length === 0;
  chipLabel.textContent = ai ? 'Understood by AI:' : 'Understood:';

  if (!keepPage) page = 1;
  renderList();

  const searching = raw.trim() !== '';
  resultsTitle.textContent = searching ? 'Matches' : 'All events';
  count.textContent = String(results.length);
  sortNote.textContent = query.terms.length ? 'Best match first' : 'Soonest first';
  notice.hidden = !relaxed;
  empty.hidden = results.length > 0;
}

/**
 * Sticky day headings ("Today", "Tomorrow", "Sat 13 Dec") before the first card of each day on the
 * page. Only when the page is in date order; a relevance-ordered result would repeat them.
 */
function renderDayHeadings(shown: { id: string; start: string }[]) {
  grid.querySelectorAll('.day-head').forEach((h) => h.remove());
  const keys = shown.map((e) => dayKey(new Date(e.start)));
  if (keys.some((k, i) => i > 0 && k < keys[i - 1]!)) return;
  let previous = '';
  shown.forEach((e) => {
    const heading = dayHeading(new Date(e.start), now);
    if (heading === previous) return;
    previous = heading;
    const h = document.createElement('h3');
    h.className = 'day-head';
    h.textContent = heading;
    grid.insertBefore(h, cards.get(e.id)!);
  });
}

/** Shows the cards of the current page, in result order, and updates the pager and the URL. */
function renderList() {
  const pages = pageCount(lastResults.length, pageSize);
  page = clampPage(page, pages);
  const [start, end] = pageRange(page, lastResults.length, pageSize);
  const visible = new Set(lastResults.slice(start, end).map((r) => r.event.id));
  for (const [id, el] of cards) el.hidden = !visible.has(id);
  for (const r of lastResults) grid.append(cards.get(r.event.id)!);
  renderDayHeadings(lastResults.slice(start, end).map((r) => r.event));

  pager.hidden = pages === 1;
  pagerPrev.disabled = page === 1;
  pagerNext.disabled = page === pages;
  pagerPages.replaceChildren(
    ...pageWindow(page, pages).map((p) => {
      const li = document.createElement('li');
      if (p === null) {
        li.textContent = '…';
        li.className = 'pager-gap';
        return li;
      }
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pager-btn pager-num';
      b.textContent = String(p);
      b.setAttribute('aria-label', `Page ${p}`);
      if (p === page) b.setAttribute('aria-current', 'page');
      b.addEventListener('click', () => goToPage(p));
      li.append(b);
      return li;
    }),
  );
  pagerStatus.textContent = lastResults.length ? `Showing ${start + 1}–${end} of ${lastResults.length}` : '';

  const url = new URL(location.href);
  if (input.value.trim() !== '') url.searchParams.set('q', input.value);
  else url.searchParams.delete('q');
  if (page > 1) url.searchParams.set('page', String(page));
  else url.searchParams.delete('page');
  url.hash = '';
  history.replaceState(null, '', url);
}

function goToPage(p: number) {
  page = p;
  renderList();
  resultsHeading.scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth', block: 'start' });
  resultsHeading.focus({ preventScroll: true });
}

/** Opens the page that holds the event, then scrolls to its card. A search that hides it is cleared first. */
function goToCard(id: string) {
  if (!lastResults.some((r) => r.event.id === id)) {
    input.value = '';
    update();
  }
  const index = lastResults.findIndex((r) => r.event.id === id);
  if (index < 0) return;
  if (pageOf(index, pageSize) !== page) {
    page = pageOf(index, pageSize);
    renderList();
  }
  showCard(id);
}

// Turning the phone or resizing the window changes the page size: stay on the same first event.
phone.addEventListener('change', () => {
  const first = (page - 1) * pageSize;
  pageSize = pageSizeFor(phone.matches);
  page = pageOf(first, pageSize);
  renderList();
});

pagerPrev.addEventListener('click', () => goToPage(page - 1));
pagerNext.addEventListener('click', () => goToPage(page + 1));

function showCard(id: string) {
  const card = cards.get(id);
  if (!card) return;
  card.scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth', block: 'start' });
  card.focus({ preventScroll: true });
  card.classList.remove('flash');
  void card.offsetWidth; // restart the animation
  card.classList.add('flash');
}

// --- Suggestions ------------------------------------------------------------------

type Option = { type: 'phrase'; suggestion: PhraseSuggestion } | { type: 'event'; event: TbilisiEvent };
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
  const events = suggestEvents(input.value, caret, lastResults);
  options = [
    ...phrases.map((suggestion): Option => ({ type: 'phrase', suggestion })),
    ...events.map((event): Option => ({ type: 'event', event })),
  ];
  active = -1;
  if (options.length === 0) {
    closeSuggestions();
    status.textContent = '';
    return;
  }
  renderSuggestions();
  status.textContent = `${options.length} suggestion${options.length === 1 ? '' : 's'}. Use the up and down arrows to choose.`;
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
  } else {
    main.textContent = option.event.title;
    hint.textContent = `event · ${dayFormat.format(new Date(option.event.start))}`;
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
  const firstEvent = options.findIndex((o) => o.type === 'event');
  if (firstEvent > 0) {
    const sep = document.createElement('li');
    sep.className = 'suggestion-group';
    sep.setAttribute('role', 'presentation');
    sep.textContent = 'Events';
    items.splice(firstEvent, 0, sep);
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
  } else {
    closeSuggestions();
    input.blur();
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
        void askAi();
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
});

for (const button of document.querySelectorAll<HTMLButtonElement>('.example')) {
  button.addEventListener('click', () => {
    input.value = button.dataset.q!;
    update();
    closeSuggestions();
  });
}

for (const link of document.querySelectorAll<HTMLAnchorElement>('.slide-link')) {
  link.addEventListener('click', (e) => {
    e.preventDefault();
    const id = link.dataset.event!;
    // Featured stays visible during a search, so its event may be filtered out of the list.
    goToCard(id);
  });
}

const params = new URLSearchParams(location.search);
input.value = params.get('q') ?? '';
page = Number(params.get('page')) || 1;
// Always: the list shows one page of it, and live pages were built earlier, so what has ended is hidden.
const linked = location.hash.startsWith('#event-') ? decodeURIComponent(location.hash.slice('#event-'.length)) : '';
update({ keepPage: true });
if (linked) goToCard(linked);

// "Back to top" appears once the list is well below the fold.
const toTop = document.querySelector<HTMLButtonElement>('.to-top');
if (toTop) {
  const sync = () => (toTop.hidden = window.scrollY < window.innerHeight * 1.5);
  window.addEventListener('scroll', sync, { passive: true });
  toTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: reducedMotion.matches ? 'auto' : 'smooth' }));
  sync();
}
