/** The feed's vector index and what is derived from it, built once per build. */
import { decodeIndex } from '../lib/embed.ts';
import { similarEvents } from '../lib/similar.ts';
import { buildIndex } from './embeddings.ts';
import { feed } from './feed.ts';

let index: Promise<Uint8Array<ArrayBuffer>> | undefined;
let similar: Promise<Map<string, string[]>> | undefined;

/** `/vectors.bin`: empty without `GEMINI_API_KEY`. */
export function feedIndex(): Promise<Uint8Array<ArrayBuffer>> {
  return (index ??= feed().then(({ events }) => buildIndex(events, { apiKey: process.env.GEMINI_API_KEY })));
}

/** Event id → ids of similar events; empty when the index is. */
export function feedSimilar(): Promise<Map<string, string[]>> {
  return (similar ??= Promise.all([feed(), feedIndex()]).then(([{ events }, bytes]) => {
    const decoded = decodeIndex(bytes.buffer);
    return decoded ? similarEvents(decoded, events) : new Map();
  }));
}
