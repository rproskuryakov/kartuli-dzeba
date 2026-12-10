/**
 * Runs the Search Worker locally under Node, with no Cloudflare tooling:
 *
 *   GEMINI_API_KEY=... npm run worker:dev        (or put it in .env; Node loads it)
 *   curl 'localhost:8787/api/search?q=jazz+tonight'
 *
 * `POST /api/submit` stores a proposed event in Sanity when SANITY_WRITE_TOKEN is set (503 otherwise).
 * Without a key it answers with the rule-based parser only. It searches the fixtures, or with
 * EVENTS_SOURCE=postgres the crawled events (read once, at start).
 */
import { createServer } from 'node:http';
import { loadFeed } from '../src/data/feed.ts';
import { routerFor } from '../worker/index.ts';

const port = Number(process.env.PORT) || 8787;
const feed = loadFeed(process.env);
const handle = routerFor(
  {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_MODEL: process.env.GEMINI_MODEL,
    GEMINI_TIMEOUT_MS: process.env.GEMINI_TIMEOUT_MS,
    ALLOWED_ORIGIN: process.env.ALLOWED_ORIGIN ?? '*',
    SANITY_WRITE_TOKEN: process.env.SANITY_WRITE_TOKEN,
  },
  () => feed,
);

createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks);
  const out = await handle(new Request(`http://localhost:${port}${req.url}`, { method: req.method, body }));
  res.writeHead(out.status, Object.fromEntries(out.headers));
  res.end(Buffer.from(await out.arrayBuffer()));
}).listen(port, () => {
  console.log(`Search Worker on http://localhost:${port}/api/search  (${process.env.GEMINI_API_KEY ? 'Gemini on' : 'rules only'})`);
});
