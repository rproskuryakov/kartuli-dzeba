/**
 * Cloudflare Worker entry. Until events move into Postgres (see docs/system-design.md) it
 * searches the fixtures, against the mock clock the site uses.
 */
import { EVENTS, MOCK_NOW } from '../src/data/events.ts';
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

export function handlerFor(env: Env) {
  const timeout = Number(env.GEMINI_TIMEOUT_MS);
  return createSearchHandler({
    events: async () => EVENTS,
    now: () => new Date(MOCK_NOW),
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
