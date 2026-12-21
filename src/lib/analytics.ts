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

export function flush(): void {
  clearTimeout(timer);
  timer = undefined;
  const url = endpoint();
  if (!url || queue.length === 0) return;
  const events = queue;
  queue = [];
  try {
    // A beacon still goes out while the page is closing.
    navigator.sendBeacon(url, JSON.stringify({ session: sessionId(), lang: document.documentElement.lang, events }));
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
