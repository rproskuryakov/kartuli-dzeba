// @ts-check
import { defineConfig, fontProviders } from 'astro/config';

// The public address, used for canonical links, the sitemap and structured data. Set SITE_URL when
// building elsewhere; the fallback is the production address.
export default defineConfig({
  site: process.env.SITE_URL || 'https://www.kartulidzeba.app',
  fonts: [
    {
      // AstroPaper's typeface. It has no Georgian or Cyrillic letters: Georgian comes from
      // Noto Sans Georgian (first in the stack), Cyrillic from the system monospace font.
      name: 'Google Sans Code',
      cssVariable: '--font-code',
      provider: fontProviders.google(),
      weights: [400, 500, 600, 700],
      styles: ['normal'],
      subsets: ['latin', 'latin-ext'],
      fallbacks: ['monospace'],
    },
    {
      name: 'Noto Sans Georgian',
      cssVariable: '--font-georgian',
      provider: fontProviders.google(),
      weights: [400, 600, 700],
      styles: ['normal'],
      subsets: ['georgian'],
      // No fallbacks: this family comes first in the font stack and covers only Georgian
      // characters, so everything else must fall through to Google Sans Code.
      fallbacks: [],
      optimizedFallbacks: false,
    },
  ],
});
