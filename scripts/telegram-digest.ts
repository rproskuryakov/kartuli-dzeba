/**
 * Posts a digest to the Telegram channel, built from the live site's own `events.json`, so every
 * link is one that works.
 *
 *   node scripts/telegram-digest.ts today --dry-run     print the message, send nothing
 *   node scripts/telegram-digest.ts weekend             post it
 *
 * Settings (environment, or `.env` when run with --env-file):
 *   TELEGRAM_BOT_TOKEN   from @BotFather; the bot must be an admin of the channel with "Post messages"
 *   TELEGRAM_CHAT_ID     the channel, e.g. @kartulidzieba
 *   SITE_URL             the address links point to; default https://www.kartulidzeba.app
 *   DATA_URL             where events.json is read from; default SITE_URL. GitHub's runners are refused
 *                        by the site's bot protection, so the workflow reads the workers.dev address.
 */
import { formatDigest, pickDigest, type DigestKind, type FeedEvent } from '../src/lib/digest.ts';

const kind = process.argv[2] as DigestKind;
const dryRun = process.argv.includes('--dry-run');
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
