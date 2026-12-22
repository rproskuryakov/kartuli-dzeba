/**
 * Logs the site's current deploy in Postgres (`site_deploys`, `site_pages`; see src/data/deploy-log.ts).
 * It reads the live site's /pages.json, so it records what is published whoever deployed it, and
 * running it twice is harmless.
 *
 *   npm run deploy:log                  whatever is live now
 *   npm run deploy:log -- --just-built  waits until the build in dist/ is what the site serves
 */
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { logDeploy, type PagesFile } from '../src/data/deploy-log.ts';
import { LOCAL_DATABASE_URL } from '../src/data/feed.ts';

const url = new URL('/pages.json', process.env.SITE_URL || 'https://www.kartulidzeba.app');
const expected = process.argv.includes('--just-built')
  ? (JSON.parse(await readFile('dist/pages.json', 'utf8')) as PagesFile).builtAt
  : undefined;

async function live(): Promise<PagesFile> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(20_000) }).catch(() => undefined);
    const file = res?.ok ? ((await res.json()) as PagesFile) : undefined;
    if (file && (!expected || file.builtAt === expected)) return file;
    if (attempt === 12) throw new Error(`${url} ${file ? 'is still an earlier build' : `could not be read (${res?.status ?? 'no answer'})`}. Run "npm run deploy:log" later`);
    await new Promise((r) => setTimeout(r, 5_000));
  }
}

const file = await live();
const client = new pg.Client({ connectionString: process.env.DATABASE_URL || LOCAL_DATABASE_URL, connectionTimeoutMillis: 10_000 });
await client.connect();
try {
  const row = await logDeploy((sql, params) => client.query(sql, params), file);
  if (!row) console.log(`The build of ${file.builtAt} is already logged.`);
  else console.log(`Logged the build of ${file.builtAt}: ${row.events} events (${row.added} new, ${row.expired} expired and ${row.withdrawn} withdrawn since the last), ${row.ended} ended pages.`);
} finally {
  await client.end();
}
