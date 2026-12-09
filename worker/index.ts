/**
 * Cloudflare Worker entry. It searches the fixtures against the mock clock the site uses, unless
 * given another `feed` (the Node dev server passes the Postgres one). Reading Postgres from a
 * Worker (Hyperdrive) is not built yet.
 */
import { loadFeed, type Feed } from '../src/data/feed.ts';
import { createSearchHandler, PhraseCache } from './handler.ts';

export interface Env {
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  /** Milliseconds to wait for Gemini before using the rule-based parser. */
  GEMINI_TIMEOUT_MS?: string;
  /** The site's origin, for CORS, such as https://example.com. */
  ALLOWED_ORIGIN?: string;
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

export default {
  fetch: (req: Request, env: Env) => handlerFor(env)(req),
};
