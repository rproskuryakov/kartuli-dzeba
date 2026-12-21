/**
 * `POST /api/events`: the site's analytics events, written to Workers Analytics Engine.
 * The body is `{ session, lang, source, visit, viewport, build, events: [{ name, at, props }] }`,
 * sent with `navigator.sendBeacon`.
 *
 * Analytics Engine has no named columns, so the order below is the schema. Never move or reuse a
 * position: add new ones at the end and bump SCHEMA.
 */

export const EVENT_NAMES = [
  'search',
  'list_shown',
  'event_opened',
  'event_viewed',
  'suggestion_picked',
  'booking_clicked',
  'calendar_clicked',
  'map_clicked',
  'event_impression',
] as const;

const SCHEMA = '4';
const MAX_BODY_BYTES = 64 * 1024;
const MAX_EVENTS = 25;
/** Longest list of event ids kept, so the blobs of one data point stay under 16 KB. */
const MAX_IDS = 60;

export interface DataPoint {
  indexes: string[];
  blobs: string[];
  doubles: number[];
}

export interface EventsDeps {
  /** The Analytics Engine binding. Without it events are accepted and dropped. */
  dataset?: { writeDataPoint: (point: DataPoint) => void };
  /** False refuses the request. */
  allow?: (req: Request) => Promise<boolean>;
  /** A browser origin besides our own that may send events. */
  allowedOrigin?: string;
}

const text = (v: unknown, max = 100): string => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v: unknown, missing: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : missing);
const flag = (v: unknown): number => (v === true ? 1 : 0);
const list = (v: unknown): string =>
  Array.isArray(v)
    ? v
        .filter((x): x is string => typeof x === 'string')
        .slice(0, MAX_IDS)
        .map((x) => x.slice(0, 80))
        .join(',')
    : '';

/** What is the same for every event of one beacon. */
export interface Visit {
  session: string;
  lang: string;
  source: string;
  visit: number;
  viewport: number;
  build: number;
}

export function toDataPoint(visit: Visit, name: string, at: number, props: Record<string, unknown>): DataPoint {
  return {
    // The sampling key: one visit's events are kept or sampled together.
    indexes: [visit.session],
    blobs: [
      name, // blob1
      text(props.event_id), // blob2
      text(props.from, 20), // blob3
      text(props.query, 200), // blob4
      text(props.kind ?? props.trigger, 20), // blob5
      text(props.of), // blob6: the event whose "similar" block was used
      list(props.shown), // blob7: the list's rows, top first
      list(props.featured), // blob8
      list(props.foryou), // blob9
      text(props.filters, 500), // blob10: as in the page address, such as when=today&cat=music
      visit.lang, // blob11
      list(props.dropped), // blob12
      text(props.reading, 20), // blob13
      text(props.list_id, 20), // blob14: the list_shown a click was made on or, on an event's page, came from
      SCHEMA, // blob15
      text(props.domain), // blob16 (since schema 2): the site a booking, calendar or map link leads to
      text(props.page, 20), // blob17 (since schema 3): home, event, category, district, submit or other
      text(props.section, 20), // blob18 (since schema 3): the part of the page a link was clicked in
      visit.source, // blob19 (since schema 4): utm_source, the site they came from, direct, or site (a tab opened from ours)
      // Analytics Engine takes 20 blobs, so one is left. Numbers have room (20 doubles).
    ],
    doubles: [
      at, // double1: the visitor's clock, ms
      num(props.position, 0), // double2: from 1; 0 is unknown
      num(props.results, -1), // double3: -1 is unknown
      flag(props.partial), // double4
      flag(props.by_meaning), // double5
      visit.viewport, // double6 (since schema 4): window width in CSS px; 0 is unknown
      visit.visit, // double7 (since schema 4): this browser's nth visit; 0 is unknown
      visit.build, // double8 (since schema 4): when the site they saw was built, ms; 0 is unknown
    ],
  };
}

export function createEventsHandler(deps: EventsDeps): (req: Request) => Promise<Response> {
  const headers: Record<string, string> = deps.allowedOrigin
    ? { 'access-control-allow-origin': deps.allowedOrigin, vary: 'origin' }
    : {};
  const answer = (status: number) => new Response(null, { status, headers });

  return async function handle(req: Request): Promise<Response> {
    if (req.method !== 'POST') return answer(405);
    const origin = req.headers.get('origin');
    if (origin && origin !== new URL(req.url).origin && origin !== deps.allowedOrigin) return answer(403);
    if (deps.allow && !(await deps.allow(req))) return answer(429);

    const raw = await req.text();
    if (raw.length > MAX_BODY_BYTES) return answer(413);
    let body: ({ events?: unknown } & { [K in keyof Visit]?: unknown }) | null;
    try {
      body = JSON.parse(raw);
    } catch {
      return answer(400);
    }
    const session = body?.session;
    if (typeof session !== 'string' || !/^[\w-]{8,64}$/.test(session) || !Array.isArray(body!.events)) return answer(400);

    const visit: Visit = {
      session,
      lang: text(body!.lang, 8),
      source: text(body!.source, 60),
      visit: num(body!.visit, 0),
      viewport: num(body!.viewport, 0),
      build: num(body!.build, 0),
    };
    for (const event of body!.events.slice(0, MAX_EVENTS)) {
      const { name, at, props } = (event ?? {}) as { name?: unknown; at?: unknown; props?: unknown };
      if (!(EVENT_NAMES as readonly unknown[]).includes(name)) continue;
      const given = typeof props === 'object' && props !== null ? (props as Record<string, unknown>) : {};
      deps.dataset?.writeDataPoint(toDataPoint(visit, name as string, num(at, Date.now()), given));
    }
    return answer(204);
  };
}
