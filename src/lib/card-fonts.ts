/** The Noto Sans files satori draws with. Build and scripts only; both run from the repository root. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SUBSETS = ['latin', 'latin-ext', 'cyrillic', 'georgian-georgian'] as const;

/** One family per subset, chained in `fontFamily`: satori only falls back between differently named families. */
export const FAMILY = SUBSETS.map((s) => `Noto ${s}`).join(', ');

export const fonts = SUBSETS.flatMap((subset) =>
  ([400, 700] as const).map((weight) => ({
    name: `Noto ${subset}`,
    weight,
    style: 'normal' as const,
    data: readFileSync(resolve('scripts/fonts', `noto-sans-${subset}-${weight}-normal.woff`)),
  })),
);
