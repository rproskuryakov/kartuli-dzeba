/**
 * `POST /api/submit`: a visitor proposes an event. It is checked, then stored in Sanity as an
 * `eventSubmission` document for a person to review in the Studio; it never reaches the site by
 * itself. The Sanity write token lives only in this Worker.
 *
 * Plain Request in, Response out, so it runs on Cloudflare Workers and under Node.
 */

export interface SubmitDeps {
  sanity?: { projectId: string; dataset: string; token: string; fetch?: typeof fetch };
  /** Browser origin allowed to call this Worker; omit for same-origin only. */
  allowedOrigin?: string;
  now?: () => Date;
  log?: (message: string) => void;
}

export interface Submission {
  title: string;
  start: string;
  venue: string;
  link?: string;
  description?: string;
  contactEmail: string;
}

export type Fields = 'title' | 'date' | 'time' | 'venue' | 'link' | 'description' | 'email';

const MAX_BODY_BYTES = 8192;
const API_VERSION = '2026-12-10';
const TZ = '+04:00';
const DAY_MS = 86_400_000;

const clean = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

/** Checks a form body. Returns the submission, or the problem with each bad field. */
export function validateSubmission(
  raw: unknown,
  now: Date,
): { ok: true; value: Submission } | { ok: false; errors: Partial<Record<Fields, string>> } {
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const errors: Partial<Record<Fields, string>> = {};

  const title = clean(body.title);
  if (!title) errors.title = 'Give the event a name.';
  else if (title.length > 120) errors.title = 'Keep the name under 120 characters.';

  const venue = clean(body.venue);
  if (!venue) errors.venue = 'Say where it takes place.';
  else if (venue.length > 120) errors.venue = 'Keep the venue under 120 characters.';

  const date = clean(body.date);
  const time = clean(body.time);
  let start = '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) errors.date = 'Pick a date.';
  if (!/^\d{2}:\d{2}$/.test(time)) errors.time = 'Pick a start time.';
  if (!errors.date && !errors.time) {
    const t = new Date(`${date}T${time}:00${TZ}`);
    if (Number.isNaN(t.getTime())) errors.date = 'That date does not exist.';
    else if (t.getTime() < now.getTime()) errors.date = 'The event has already started.';
    else if (t.getTime() > now.getTime() + 548 * DAY_MS) errors.date = 'That is too far ahead.';
    else start = t.toISOString();
  }

  const email = clean(body.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) errors.email = 'Enter an email we can reach you on.';

  let link = clean(body.link);
  if (link) {
    try {
      const u = new URL(link);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('scheme');
      if (link.length > 500) throw new Error('long');
      link = u.href;
    } catch {
      errors.link = 'Enter a full web address starting with https://';
    }
  }

  // Keep line breaks in the description, collapse everything else.
  const description = (typeof body.description === 'string' ? body.description : '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (description.length > 1500) errors.description = 'Keep the description under 1500 characters.';

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: { title, start, venue, contactEmail: email, ...(link ? { link } : {}), ...(description ? { description } : {}) },
  };
}

export function createSubmitHandler(deps: SubmitDeps): (req: Request) => Promise<Response> {
  const log = deps.log ?? (() => {});
  const now = deps.now ?? (() => new Date());
  const corsHeaders: Record<string, string> = deps.allowedOrigin
    ? { 'access-control-allow-origin': deps.allowedOrigin, vary: 'origin' }
    : {};
  const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...corsHeaders, ...extra },
    });

  return async function handle(req: Request): Promise<Response> {
    if (new URL(req.url).pathname !== '/api/submit') return json({ error: 'not found' }, 404);
    if (req.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: { ...corsHeaders, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' },
      });
    }
    if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405, { allow: 'POST, OPTIONS' });
    if (!deps.sanity?.token) return json({ error: 'Submissions are not open yet.' }, 503);

    const text = await req.text();
    if (text.length > MAX_BODY_BYTES) return json({ error: 'request too large' }, 413);
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return json({ error: 'body must be JSON' }, 400);
    }

    // The form has a hidden field that people leave empty and bots fill. Pretend it worked.
    if (clean((body as { website?: unknown } | null)?.website)) return json({ ok: true });

    const checked = validateSubmission(body, now());
    if (!checked.ok) return json({ error: 'Some fields need a look.', errors: checked.errors }, 422);

    const { projectId, dataset, token } = deps.sanity;
    try {
      const res = await (deps.sanity.fetch ?? fetch)(
        `https://${projectId}.api.sanity.io/v${API_VERSION}/data/mutate/${dataset}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
          body: JSON.stringify({
            // The dot in the id keeps the document out of anonymous reads of the public dataset:
            // it holds the sender's email.
            mutations: [{ create: { _id: `submission.${crypto.randomUUID()}`, _type: 'eventSubmission', status: 'new', submittedAt: now().toISOString(), ...checked.value } }],
          }),
        },
      );
      if (!res.ok) {
        log(`sanity refused the submission: HTTP ${res.status}`);
        return json({ error: 'We could not save your event. Please try again later.' }, 502);
      }
    } catch (err) {
      log(`sanity unreachable: ${err instanceof Error ? err.message : 'unexpected error'}`);
      return json({ error: 'We could not save your event. Please try again later.' }, 502);
    }
    return json({ ok: true });
  };
}
