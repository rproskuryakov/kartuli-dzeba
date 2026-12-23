/** Site-wide settings. */

/**
 * "Support me" links in the header. Add other platforms here.
 */
export const SUPPORT_LINKS = [
  { name: 'Boosty', url: 'https://boosty.to/noisyrave/donate' },
  { name: 'Ko-fi', url: 'https://ko-fi.com/noisyrave/goal?g=0' },
] as const;

/** The Telegram channel; the digest bot posts there (see `scripts/telegram-digest.ts`). */
export const TELEGRAM_CHANNEL = { name: 'Telegram', url: 'https://t.me/kartulidzieba' } as const;

/** The address people write to about their data, shown on /privacy. */
export const PRIVACY_EMAIL: string = 'noisyrave@gmail.com';

export const SITE_NAME = 'kartuli dzieba';
/** The name in Georgian, shown beside the Latin one. */
export const SITE_NAME_KA = 'ქართული ძიება';
export const SITE_DESCRIPTION =
  "What's on in Tbilisi: concerts, theatre, nightlife and more, with plain-language search.";
