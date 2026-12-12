/**
 * Embeddings for semantic search: the text that stands for an event, the call to Gemini, and the
 * vector index file (`/vectors.bin`) the build writes and the Search Worker reads. No Node or
 * browser APIs, so it runs in both.
 *
 * Vectors are stored as int8 (each scaled so its largest value is 127), which keeps 98% of the
 * full-precision top results at a quarter of the size; the query stays in floats.
 */
import type { TbilisiEvent } from '../data/events.ts';

export const EMBEDDING_MODEL = 'gemini-embedding-2';
export const EMBEDDING_DIMS = 768;
/** Texts per request. */
export const BATCH_SIZE = 50;

/** gemini-embedding-2 takes no task type; the task is written into the text. */
export function docText(e: Pick<TbilisiEvent, 'title' | 'titleKa' | 'categories' | 'venue' | 'description' | 'tags'>): string {
  const title = [e.title, e.titleKa].filter(Boolean).join(' / ');
  const text = [e.categories.join(', '), e.venue, e.description, e.tags.join(', ')].filter(Boolean).join('. ');
  return `title: ${title} | text: ${text}`;
}

export const queryText = (phrase: string) => `task: search result | query: ${phrase}`;

export function quantize(values: ArrayLike<number>): Int8Array {
  let max = 0;
  for (let i = 0; i < values.length; i++) max = Math.max(max, Math.abs(values[i]!));
  const out = new Int8Array(values.length);
  if (max > 0) for (let i = 0; i < values.length; i++) out[i] = Math.round((values[i]! / max) * 127);
  return out;
}

export interface EmbedOptions {
  apiKey: string;
  /** Replaceable in tests. */
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
  /** Waits before each retry of a rate limit, server error or dropped connection. */
  retryDelaysMs?: number[];
}

/** One request: at most `BATCH_SIZE` texts, one vector each, in order. Never puts the key in an error. */
export async function embedBatch(texts: string[], opts: EmbedOptions): Promise<number[][]> {
  const doFetch = opts.fetch ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const delays = opts.retryDelaysMs ?? [5_000, 30_000, 60_000];
  const body = JSON.stringify({
    requests: texts.map((text) => ({
      model: `models/${EMBEDDING_MODEL}`,
      content: { parts: [{ text }] },
      outputDimensionality: EMBEDDING_DIMS,
    })),
  });
  for (let attempt = 0; ; attempt++) {
    let failure: string;
    let retry = true;
    try {
      const res = await doFetch(`https://generativelanguage.googleapis.com/v1beta/models/${EMBEDDING_MODEL}:batchEmbedContents`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': opts.apiKey },
        body,
        signal: AbortSignal.timeout(opts.timeoutMs ?? 60_000),
      });
      if (res.ok) {
        const answer = (await res.json()) as { embeddings?: { values?: number[] }[] };
        const vectors = answer.embeddings?.map((e) => e.values ?? []) ?? [];
        if (vectors.length === texts.length && vectors.every((v) => v.length === EMBEDDING_DIMS)) return vectors;
        failure = 'the answer does not have one vector per text';
        retry = false;
      } else {
        failure = `HTTP ${res.status}`;
        retry = res.status === 429 || res.status >= 500;
      }
    } catch (err) {
      failure = err instanceof Error && err.name === 'TimeoutError' ? 'timed out' : 'request failed';
    }
    if (!retry || attempt >= delays.length) throw new Error(`embedding failed: ${failure}`);
    await sleep(delays[attempt]!);
  }
}

// ---------------------------------------------------------------------------
// The index file: "KDV1", the header's length (uint32, little-endian), a JSON header
// {model, dims, ids}, then dims int8 values for each id in order.

const MAGIC = 'KDV1';

export interface VectorIndex {
  model: string;
  dims: number;
  ids: string[];
  /** `ids.length * dims` values. */
  data: Int8Array;
}

export function encodeIndex(entries: { id: string; vector: Int8Array }[]): Uint8Array<ArrayBuffer> {
  const header = new TextEncoder().encode(
    JSON.stringify({ model: EMBEDDING_MODEL, dims: EMBEDDING_DIMS, ids: entries.map((e) => e.id) }),
  );
  const out = new Uint8Array(8 + header.length + entries.length * EMBEDDING_DIMS);
  out.set(new TextEncoder().encode(MAGIC), 0);
  new DataView(out.buffer).setUint32(4, header.length, true);
  out.set(header, 8);
  entries.forEach((e, i) => {
    if (e.vector.length !== EMBEDDING_DIMS) throw new Error(`vector for ${e.id} has ${e.vector.length} values`);
    out.set(new Uint8Array(e.vector.buffer, e.vector.byteOffset, e.vector.length), 8 + header.length + i * EMBEDDING_DIMS);
  });
  return out;
}

/**
 * Reads an index file. Null if it is empty, damaged, or made with another model or size than the
 * query would be embedded with.
 */
export function decodeIndex(file: ArrayBuffer): VectorIndex | null {
  if (file.byteLength < 8 || new TextDecoder().decode(new Uint8Array(file, 0, 4)) !== MAGIC) return null;
  const headerLength = new DataView(file).getUint32(4, true);
  if (8 + headerLength > file.byteLength) return null;
  let header: { model?: unknown; dims?: unknown; ids?: unknown };
  try {
    header = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 8, headerLength)));
  } catch {
    return null;
  }
  const { model, dims, ids } = header;
  if (model !== EMBEDDING_MODEL || dims !== EMBEDDING_DIMS || !Array.isArray(ids)) return null;
  if (file.byteLength !== 8 + headerLength + ids.length * dims) return null;
  return { model, dims, ids: ids as string[], data: new Int8Array(file, 8 + headerLength) };
}

/** Each index's vector lengths, worked out once. */
const normsOf = new WeakMap<VectorIndex, Float64Array>();

function norms({ ids, dims, data }: VectorIndex): Float64Array {
  const out = new Float64Array(ids.length);
  for (let row = 0, at = 0; row < ids.length; row++) {
    let sum = 0;
    for (let i = 0; i < dims; i++, at++) sum += data[at]! * data[at]!;
    out[row] = Math.sqrt(sum) || 1;
  }
  return out;
}

/** The cosine similarity of the query to every event in the index, in index order. */
export function similarities(index: VectorIndex, query: ArrayLike<number>): { id: string; score: number }[] {
  const { dims, data } = index;
  let queryNorm = 0;
  for (let i = 0; i < dims; i++) queryNorm += query[i]! * query[i]!;
  queryNorm = Math.sqrt(queryNorm) || 1;
  let lengths = normsOf.get(index);
  if (!lengths) normsOf.set(index, (lengths = norms(index)));
  return index.ids.map((id, row) => {
    let dot = 0;
    for (let i = 0, at = row * dims; i < dims; i++, at++) dot += data[at]! * query[i]!;
    return { id, score: dot / (lengths[row]! * queryNorm) };
  });
}
