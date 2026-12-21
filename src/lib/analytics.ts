// Sends each event to two places, either of which may be off: the PostHog global that
// Analytics.astro installs, and our own Worker (`/api/events`, which writes to Workers Analytics
// Engine). Both are no-ops when not configured, blocked, or running under Node tests.
type PostHog = { capture: (name: string, props?: Record<string, unknown>) => void };

export interface SentEvent {
  name: string;
  /** When it happened on the visitor's clock, in ms. */
  at: number;
  props: Record<string, unknown>;
}

/** A batch waits this long for company before it is sent. */
const FLUSH_MS = 1000;
/** Keeps one beacon well under the Worker's size limit. */
const BATCH = 10;
const SESSION_KEY = 'kartuli-dzeba:session';
const LIST_KEY = 'kartuli-dzeba:list';
const SOURCE_KEY = 'kartuli-dzeba:source';
const VISIT_KEY = 'kartuli-dzeba:visit';
/** In localStorage: how many visits this browser has made. A count, not an id. */
const VISITS_KEY = 'kartuli-dzeba:visits';

let queue: SentEvent[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let listening = false;
let session = '';

/** A random id for this tab, gone when it closes: it ties a click to the list it was made on. */
function sessionId(): string {
  if (session) return session;
  try {
    session = sessionStorage.getItem(SESSION_KEY) ?? '';
  } catch {
    // Storage can be refused; the id then lasts one page.
  }
  session ||= crypto.randomUUID();
  try {
    sessionStorage.setItem(SESSION_KEY, session);
  } catch {
    // As above.
  }
  return session;
}

/** The Worker's address, which Analytics.astro writes into the head; empty when it is off. */
function endpoint(): string {
  return globalThis.document?.querySelector<HTMLMetaElement>('meta[name="events-api"]')?.content ?? '';
}

/** The kind of page an address is, sent with every event. */
export function pageKind(path: string): string {
  if (path === '/' || path === '/index.html') return 'home';
  const first = path.split('/')[1]!;
  if (first === 'events') return 'event';
  return ['category', 'district', 'submit'].includes(first) ? first : 'other';
}

const enabled = (): boolean => endpoint() !== '' && navigator.doNotTrack !== '1';

/**
 * Keeps the id of the list the visitor is choosing from (a `list_shown`), so a click on an event's
 * own page still names it. An empty id forgets it: the visitor came some other way.
 */
export function setList(id: string): void {
  try {
    if (id && enabled()) sessionStorage.setItem(LIST_KEY, id);
    else sessionStorage.removeItem(LIST_KEY);
  } catch {
    // Storage can be refused; clicks then name no list.
  }
}

function currentList(): string | undefined {
  try {
    return sessionStorage.getItem(LIST_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Where a visit came from: the link's `utm_source`, else the other site's domain, else `direct`, or
 * `site` for a tab opened from one of our own pages. `kept` is what the tab already had: only a new
 * arrival from outside replaces it, not a reload or Back (`fresh` false), which repeat the old referrer.
 */
export function visitSource(search: string, referrer: string, origin: string, kept: string, fresh: boolean): string {
  if (kept && !fresh) return kept;
  const utm = new URLSearchParams(search).get('utm_source')?.trim().toLowerCase().slice(0, 40);
  if (utm) return utm;
  const from = URL.canParse(referrer) ? new URL(referrer) : null;
  if (from && from.origin !== origin) return from.hostname.replace(/^www\./, '');
  return kept || (from ? 'site' : 'direct');
}

let source = '';
let visit = 0;

/** Reads the source and counts the visit. Runs once per page, on import. */
function arrive(): void {
  if (!enabled()) return;
  const kept = sessionStorage.getItem(SOURCE_KEY) ?? '';
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  source = visitSource(location.search, document.referrer, location.origin, kept, nav?.type === 'navigate');
  sessionStorage.setItem(SOURCE_KEY, source);
  visit = Number(sessionStorage.getItem(VISIT_KEY)) || 0;
  if (visit) return;
  visit = Number(localStorage.getItem(VISITS_KEY)) || 0;
  // A tab opened from one of our pages belongs to the visit it was opened in.
  if (source !== 'site' || !visit) localStorage.setItem(VISITS_KEY, String(++visit));
  sessionStorage.setItem(VISIT_KEY, String(visit));
}

try {
  arrive();
} catch {
  // Storage can be refused; the events then go without a visit number.
}

export function flush(): void {
  clearTimeout(timer);
  timer = undefined;
  const url = endpoint();
  if (!url || queue.length === 0) return;
  const events = queue;
  queue = [];
  try {
    // A beacon still goes out while the page is closing.
    const body = {
      session: sessionId(),
      lang: document.documentElement.lang,
      source,
      visit,
      viewport: innerWidth,
      build: Number(document.querySelector<HTMLMetaElement>('meta[name="build-time"]')?.content) || 0,
      events,
    };
    navigator.sendBeacon(url, JSON.stringify(body));
  } catch {
    // Analytics must never break the page.
  }
}

function send(name: string, props: Record<string, unknown>): void {
  if (!enabled()) return;
  if (!listening) {
    listening = true;
    addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
    });
  }
  queue.push({ name, at: Date.now(), props });
  if (queue.length >= BATCH) flush();
  else timer ??= setTimeout(flush, FLUSH_MS);
}

export function track(name: string, given: Record<string, unknown> = {}): void {
  const props = globalThis.location ? { page: pageKind(location.pathname), ...given } : given;
  try {
    (globalThis as { posthog?: PostHog }).posthog?.capture(name, props);
  } catch {
    // Analytics must never break the page.
  }
  try {
    send(name, props);
  } catch {
    // As above.
  }
}

/**
 * Tracks clicks on links marked `data-track="<event name>"`, with `data-ev` (the event's id),
 * `data-kind`, `data-from` and `data-section` (the part of the page), plus the site the link leads
 * to and the list the visitor came from. Delegated, so links the script draws later count too, and
 * middle clicks count as well.
 */
export function trackLinks(root: Document): void {
  const onClick = (e: MouseEvent) => {
    if (e.button > 1) return; // a right click only opens the menu
    const link = (e.target as Element).closest<HTMLAnchorElement>('a[data-track]');
    if (!link) return;
    const { track: name, ev, kind, from, section } = link.dataset;
    // Empty for our own files, such as the .ics ones.
    const domain = link.host === location.host ? '' : link.hostname.replace(/^www\./, '');
    track(name!, { event_id: ev, kind, from, section, domain, list_id: currentList() });
  };
  root.addEventListener('click', onClick);
  root.addEventListener('auxclick', onClick);
}
