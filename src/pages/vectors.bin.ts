import type { APIRoute } from 'astro';
import { buildIndex } from '../data/embeddings.ts';
import { feed } from '../data/feed.ts';

/** The embeddings of the events on the page, for semantic search: see `src/lib/embed.ts`. */
export const GET: APIRoute = async () => {
  const { events } = await feed();
  return new Response(await buildIndex(events, { apiKey: process.env.GEMINI_API_KEY }), {
    headers: { 'Content-Type': 'application/octet-stream' },
  });
};
