/**
 * The feed as the pages see it (build time only): loaded once, with the vector index, categories
 * guessed for events that have none, and similar events. Apart from `feed.ts` because the Worker
 * imports that one, and the index needs Node's file system.
 */
import { fillCategories } from '../lib/categorize.ts';
import { decodeIndex } from '../lib/embed.ts';
import { SHOWN, similarEvents } from '../lib/similar.ts';
import { buildIndex } from './embeddings.ts';
import { loadFeed, type Feed } from './feed.ts';

let loaded: Promise<Feed> | undefined;
let index: Promise<Uint8Array<ArrayBuffer>> | undefined;
let filled: Promise<Feed> | undefined;
let similar: Promise<Map<string, string[]>> | undefined;

const sourceFeed = () => (loaded ??= loadFeed());

/** The feed for this build, shared by the pages and the calendar files. */
export function feed(): Promise<Feed> {
  return (filled ??= Promise.all([sourceFeed(), feedIndex()]).then(([source, bytes]) => {
    const decoded = decodeIndex(bytes.buffer);
    return decoded ? { ...source, events: fillCategories(decoded, source.events) } : source;
  }));
}

/**
 * `/vectors.bin`: empty without `GEMINI_API_KEY`. Made from the sources' own categories, so a
 * guessed one never changes what an event is close to.
 */
export function feedIndex(): Promise<Uint8Array<ArrayBuffer>> {
  return (index ??= sourceFeed().then(({ events }) => buildIndex(events, { apiKey: process.env.GEMINI_API_KEY })));
}

/** Event id → ids of similar events; empty when the index is. */
export function feedSimilar(): Promise<Map<string, string[]>> {
  return (similar ??= Promise.all([feed(), feedIndex()]).then(([{ events }, bytes]) => {
    const decoded = decodeIndex(bytes.buffer);
    return decoded ? similarEvents(decoded, events) : new Map();
  }));
}

/**
 * The same for events that are over: which upcoming ones to show on their pages. Uses only vectors
 * already in the cache, so old events never cost a Gemini call.
 */
export async function endedSimilar(): Promise<Map<string, string[]>> {
  const [{ events, ended }, bytes] = await Promise.all([feed(), feedIndex()]);
  const decoded = decodeIndex(bytes.buffer);
  const old = decodeIndex((await buildIndex(ended, { cachedOnly: true, log: () => {} })).buffer);
  return decoded && old ? similarEvents(decoded, events, SHOWN, { index: old, events: ended }) : new Map();
}
