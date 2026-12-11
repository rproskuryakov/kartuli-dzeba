/**
 * Posts a digest to the Telegram channel, built from the live site's own `events.json`, so every
 * link is one that works.
 *
 *   node scripts/telegram-digest.ts today --dry-run     print the message, send nothing
 *   node scripts/telegram-digest.ts weekend             post it
 *   node scripts/telegram-digest.ts today --slides out  also write the Instagram carousel (slide_01.png …
 *                                                       and instagram_caption.txt) into out/; works with
 *                                                       --dry-run and without Telegram settings
 *
 * Settings (environment, or `.env` when run with --env-file):
 *   TELEGRAM_BOT_TOKEN   from @BotFather; the bot must be an admin of the channel with "Post messages"
 *   TELEGRAM_CHAT_ID     the channel, e.g. @kartulidzieba
 *   SITE_URL             the address links point to; default https://www.kartulidzeba.app
 *   INSTAGRAM_HANDLE     optional, e.g. @kartulidzeba; shown on the last slide and in the caption
 *   DATA_URL             where events.json is read from; default SITE_URL. GitHub's runners are refused
 *                        by the site's bot protection, so the workflow reads the workers.dev address.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { buildCaption, buildSlides } from '../src/lib/carousel.ts';
import { formatDigest, pickDigest, type DigestKind, type FeedEvent } from '../src/lib/digest.ts';

const kind = process.argv[2] as DigestKind;
const dryRun = process.argv.includes('--dry-run');
const slidesAt = process.argv.indexOf('--slides');
const slidesDir = slidesAt > 0 ? process.argv[slidesAt + 1] : undefined;
if (slidesAt > 0 && (!slidesDir || slidesDir.startsWith('--'))) {
  console.error('--slides needs a directory');
  process.exit(2);
}
if (kind !== 'today' && kind !== 'weekend') {
  console.error('usage: telegram-digest.ts <today|weekend> [--dry-run]');
  process.exit(2);
}
const site = (process.env.SITE_URL || 'https://www.kartulidzeba.app').replace(/\/$/, '');

const dataSite = (process.env.DATA_URL || site).replace(/\/$/, '');
const res = await fetch(`${dataSite}/events.json`, { headers: { 'User-Agent': 'kartuli-dzieba-digest/1.0' } });
if (!res.ok) {
  console.error(`events.json answered ${res.status}`);
  process.exit(1);
}
const feed = (await res.json()) as { demo?: boolean; events: FeedEvent[] };
if (feed.demo) {
  console.error('The site is serving demo data; not posting.');
  process.exit(1);
}

const now = new Date();
const picks = pickDigest(feed.events, kind, now);
const text = formatDigest(kind, picks, now, site);
if (!text) {
  console.log(`Nothing worth posting for "${kind}".`);
  process.exit(0);
}
if (slidesDir) {
  const handle = process.env.INSTAGRAM_HANDLE || undefined;
  const { renderSlides } = await import('./carousel-render.ts');
  const pngs = await renderSlides(buildSlides(kind, picks, now, handle));
  mkdirSync(slidesDir, { recursive: true });
  pngs.forEach((png, i) => writeFileSync(`${slidesDir}/slide_${String(i + 1).padStart(2, '0')}.png`, png));
  writeFileSync(`${slidesDir}/instagram_caption.txt`, buildCaption(kind, picks, now, site, handle) + '\n');
  console.log(`Wrote ${pngs.length} slides and the caption to ${slidesDir}/`);
}
if (dryRun) {
  console.log(text);
  console.log(`\n(dry run: ${picks.length} events, ${text.length} characters)`);
  process.exit(0);
}

const token = process.env.TELEGRAM_BOT_TOKEN;
const chat = process.env.TELEGRAM_CHAT_ID;
if (!token || !chat) {
  console.log('TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID is not set, so nothing was posted. Use --dry-run to preview.');
  process.exit(0);
}
const sent = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ chat_id: chat, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } }),
});
const body = (await sent.json()) as { ok: boolean; description?: string };
if (!body.ok) {
  console.error(`Telegram refused the post: ${body.description ?? sent.status}`);
  process.exit(1);
}
console.log(`Posted ${picks.length} events to ${chat}.`);
