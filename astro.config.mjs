// @ts-check
import { defineConfig, fontProviders } from 'astro/config';

// A live-data build is the one deployed beside the Worker, so it calls it unless told otherwise. This
// covers `npm run deploy` and Cloudflare's own build of each push, which only runs `npm run build`.
if (process.env.EVENTS_SOURCE === 'postgres') {
  process.env.PUBLIC_SEARCH_API ??= '/api/search';
  process.env.PUBLIC_SUBMIT_API ??= '/api/submit';
  process.env.PUBLIC_EVENTS_API ??= '/api/events';
}

// The public address, used for canonical links, the sitemap and structured data. Set SITE_URL when
// building elsewhere; the fallback is the production address.
export default defineConfig({
  site: process.env.SITE_URL || 'https://www.kartulidzeba.app',
  fonts: [
    {
      // Body text. Covers Latin and Cyrillic; Georgian comes from Noto Sans Georgian (first in the stack).
      name: 'Inter',
      cssVariable: '--font-sans',
      provider: fontProviders.google(),
      weights: [400, 500, 600],
      styles: ['normal'],
      subsets: ['latin', 'latin-ext', 'cyrillic'],
      fallbacks: ['system-ui', 'sans-serif'],
    },
    {
      // Accent face for times and prices. AstroPaper's typeface. It has no Georgian or Cyrillic letters: Georgian comes from
      // Noto Sans Georgian (first in the stack).
      name: 'Google Sans Code',
      cssVariable: '--font-code',
      provider: fontProviders.google(),
      weights: [400, 600],
      styles: ['normal'],
      subsets: ['latin', 'latin-ext'],
      fallbacks: ['monospace'],
    },
    {
      name: 'Noto Sans Georgian',
      cssVariable: '--font-georgian',
      provider: fontProviders.google(),
      weights: [400, 500, 600],
      styles: ['normal'],
      subsets: ['georgian'],
      // No fallbacks: this family comes first in the font stack and covers only Georgian
      // characters, so everything else must fall through to Google Sans Code.
      fallbacks: [],
      optimizedFallbacks: false,
    },
  ],
});
