/**
 * Cloudflare Worker entry. It searches the fixtures against the mock clock the site uses, unless
 * given another `feed` (the Node dev server passes the Postgres one). Reading Postgres from a
 * Worker (Hyperdrive) is not built yet.
 */
import { loadFeed, type Feed } from '../src/data/feed.ts';
import { createSearchHandler, PhraseCache } from './handler.ts';
import { createSubmitHandler } from './submit.ts';

export interface Env {
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  /** Milliseconds to wait for Gemini before using the rule-based parser. */
  GEMINI_TIMEOUT_MS?: string;
  /** The site's origin, for CORS, such as https://example.com. */
  ALLOWED_ORIGIN?: string;
  /** Sanity project and dataset that receive submitted events (default: this site's). */
  SANITY_PROJECT_ID?: string;
  SANITY_DATASET?: string;
  /** Secret. A token that can create documents (role "Editor"). Without it `/api/submit` answers 503. */
  SANITY_WRITE_TOKEN?: string;
}

// Kept across requests while this isolate lives.
const cache = new PhraseCache();

export function handlerFor(env: Env, feed: () => Promise<Feed> = () => loadFeed({})) {
  const timeout = Number(env.GEMINI_TIMEOUT_MS);
  return createSearchHandler({
    load: async () => {
      const f = await feed();
      // Fixtures keep their fixed clock; live data is searched against the real one.
      return { events: f.events, now: f.live ? new Date() : new Date(f.now) };
    },
    gemini: env.GEMINI_API_KEY
      ? {
          apiKey: env.GEMINI_API_KEY,
          model: env.GEMINI_MODEL,
          timeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : undefined,
        }
      : undefined,
    allowedOrigin: env.ALLOWED_ORIGIN,
    cache,
    log: (m) => console.warn(m),
  });
}

export function submitHandlerFor(env: Env) {
  return createSubmitHandler({
    sanity: env.SANITY_WRITE_TOKEN
      ? { projectId: env.SANITY_PROJECT_ID || 'fvep8sfk', dataset: env.SANITY_DATASET || 'production', token: env.SANITY_WRITE_TOKEN }
      : undefined,
    allowedOrigin: env.ALLOWED_ORIGIN,
    log: (m) => console.warn(m),
  });
}

/** Routes by path: `/api/submit` stores a proposed event, everything else is search. */
export function routerFor(env: Env, feed?: () => Promise<Feed>) {
  const search = handlerFor(env, feed);
  const submit = submitHandlerFor(env);
  return (req: Request) => (new URL(req.url).pathname === '/api/submit' ? submit(req) : search(req));
}

export default {
  fetch: (req: Request, env: Env) => routerFor(env)(req),
};
