/**
 * Builds the vector index for the events in the feed (Node, at build time). Vectors are cached by
 * a hash of the text in `.cache/embeddings/`, so a build only pays for new or changed events.
 *
 * Without `GEMINI_API_KEY` the index is empty. If Gemini fails part way, the events embedded so
 * far are kept and the rest are left out; either way the build succeeds and search falls back to
 * words for the events that have no vector.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import {
  BATCH_SIZE,
  docText,
  embedBatch,
  EMBEDDING_DIMS,
  EMBEDDING_MODEL,
  encodeIndex,
  quantize,
  type EmbedOptions,
} from '../lib/embed.ts';
import type { TbilisiEvent } from './events.ts';

export const CACHE_DIR = '.cache/embeddings';

export interface BuildIndexOptions extends Omit<EmbedOptions, 'apiKey'> {
  apiKey?: string;
  cacheDir?: string;
  /** Never call Gemini: only events whose text was embedded before get a vector. */
  cachedOnly?: boolean;
  log?: (message: string) => void;
}

const hash = (text: string) => createHash('sha1').update(text).digest('hex');

/** Hash of the text → its int8 vector in base64. */
type Cache = Record<string, string>;

async function readCache(path: string): Promise<Cache> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as Cache;
  } catch {
    return {}; // missing or damaged: embed again
  }
}

async function writeCache(path: string, cache: Cache): Promise<void> {
  // Written aside and renamed, so an interrupted build can't leave half a file.
  await writeFile(`${path}.tmp`, JSON.stringify(cache));
  await rename(`${path}.tmp`, path);
}

export async function buildIndex(events: TbilisiEvent[], options: BuildIndexOptions = {}): Promise<Uint8Array<ArrayBuffer>> {
  const log = options.log ?? ((m: string) => console.warn(m));
  const { apiKey } = options;
  if (!apiKey && !options.cachedOnly) {
    log('GEMINI_API_KEY is not set: the vector index is empty, so search matches words only.');
    return encodeIndex([]);
  }

  const dir = options.cacheDir ?? CACHE_DIR;
  await mkdir(dir, { recursive: true });
  const path = `${dir}/${EMBEDDING_MODEL}-${EMBEDDING_DIMS}.json`;
  const cache = await readCache(path);

  const texts = events.map((e) => docText(e));
  // Showings of one thing often share their text; embed it once.
  const missing = options.cachedOnly ? [] : [...new Set(texts)].filter((t) => !cache[hash(t)]);
  try {
    for (let i = 0; i < missing.length; i += BATCH_SIZE) {
      const batch = missing.slice(i, i + BATCH_SIZE);
      const vectors = await embedBatch(batch, { ...options, apiKey: apiKey! });
      vectors.forEach((v, j) => {
        cache[hash(batch[j]!)] = Buffer.from(quantize(v).buffer).toString('base64');
      });
      await writeCache(path, cache);
    }
  } catch (err) {
    log(`WARNING: ${err instanceof Error ? err.message : err}. Some events have no vector.`);
  }

  const entries = events.flatMap((event, i) => {
    const stored = cache[hash(texts[i]!)];
    if (!stored) return [];
    return [{ id: event.id, vector: new Int8Array(Uint8Array.from(Buffer.from(stored, 'base64')).buffer) }];
  });
  log(`Vector index: ${entries.length} of ${events.length} events (${missing.length} texts were new).`);
  return encodeIndex(entries);
}
