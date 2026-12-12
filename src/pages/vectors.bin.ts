import type { APIRoute } from 'astro';
import { feedIndex } from '../data/feed-vectors.ts';

/** The embeddings of the events on the page, for semantic search: see `src/lib/embed.ts`. */
export const GET: APIRoute = async () =>
  new Response(await feedIndex(), { headers: { 'Content-Type': 'application/octet-stream' } });
