/**
 * Draws the carousel slides (1080×1350 PNG) with satori (layout → SVG, fonts embedded as outlines,
 * so no system fonts are needed, Georgian included) and sharp (SVG → PNG). Layout data comes
 * from `src/lib/carousel.ts`.
 */
import { readFileSync } from 'node:fs';
import satori from 'satori';
import sharp from 'sharp';
import type { Slide } from '../src/lib/carousel.ts';

const W = 1080;
const H = 1350;
const BG = '#14110f';
const FG = '#f5efe6';
const MUTED = '#a99f92';
const ACCENT = '#e8a33d';
const CARD = '#211c18';

const SUBSETS = ['latin', 'latin-ext', 'cyrillic', 'georgian-georgian'] as const;
const FAMILY = SUBSETS.map((s) => `Noto ${s}`).join(', ');
const dir = new URL('./fonts/', import.meta.url);
/** One family per subset, chained in `fontFamily`: satori only falls back between differently named families. */
const fonts = SUBSETS.flatMap((subset) =>
  ([400, 700] as const).map((weight) => ({
    name: `Noto ${subset}`,
    weight,
    style: 'normal' as const,
    data: readFileSync(new URL(`noto-sans-${subset}-${weight}-normal.woff`, dir)),
  })),
);

type Node = { type: string; props: { style?: Record<string, unknown>; children?: unknown; [k: string]: unknown } };
const el = (type: string, style: Record<string, unknown>, children?: unknown): Node => ({
  type,
  props: { style: { display: 'flex', ...style }, children },
});

function frame(n: number, total: number, body: Node[]): Node {
  return el('div', { width: W, height: H, background: BG, flexDirection: 'column', fontFamily: FAMILY, position: 'relative' }, [
    el('div', { height: 14, background: ACCENT }),
    ...body,
    el('div', { position: 'absolute', left: 72, right: 72, bottom: 60, justifyContent: 'space-between', fontSize: 30 }, [
      el('div', { color: ACCENT, fontWeight: 700 }, 'kartulidzeba.app'),
      el('div', { color: MUTED }, `${n}/${total}`),
    ]),
  ]);
}

function tree(slide: Slide, n: number, total: number): Node {
  if (slide.kind === 'cover') {
    return frame(n, total, [
      el('div', { flexDirection: 'column', padding: '100px 72px 0' }, [
        el('div', { color: ACCENT, fontSize: 36, fontWeight: 700 }, "WHAT'S ON IN TBILISI"),
        el('div', { color: FG, fontSize: 128, fontWeight: 700, lineHeight: 1.15, marginTop: 160 }, slide.heading),
        el('div', { color: MUTED, fontSize: 48, marginTop: 40 }, slide.sub),
      ]),
      el('div', { position: 'absolute', left: 72, bottom: 230, background: ACCENT, color: BG, fontSize: 44, fontWeight: 700, padding: '24px 48px', borderRadius: 20 }, `${slide.count} picks · swipe`),
    ]);
  }
  if (slide.kind === 'list') {
    return frame(n, total, [
      el('div', { flexDirection: 'column', padding: '76px 60px 0', gap: 24 }, slide.rows.map((r) =>
        el('div', { flexDirection: 'column', background: CARD, borderRadius: 28, padding: '34px 40px', height: 270, justifyContent: 'space-between' }, [
          el('div', { flexDirection: 'column' }, [
            el('div', { color: ACCENT, fontSize: 30, fontWeight: 700 }, r.label),
            // Long titles are cut to two lines.
            el('div', { color: FG, fontSize: 54, fontWeight: 700, lineHeight: 1.25, marginTop: 14, lineClamp: 2, overflow: 'hidden' }, r.title),
          ]),
          el('div', { color: MUTED, fontSize: 32, lineClamp: 1, overflow: 'hidden' }, r.meta),
        ]),
      )),
    ]);
  }
  const lines: [string, 'fg' | 'accent' | 'muted'][] = [
    ['Every event has its own page with', 'muted'],
    ['venue, price and booking link:', 'muted'],
    ['kartulidzeba.app', 'accent'],
    ['Search in plain words:', 'muted'],
    ['“jazz this weekend”', 'fg'],
    ['Know an event we missed?', 'muted'],
    ['Submit it on the site.', 'muted'],
  ];
  const colour = { fg: FG, accent: ACCENT, muted: MUTED };
  return frame(n, total, [
    el('div', { flexDirection: 'column', padding: '120px 72px 0' }, [
      el('div', { color: FG, fontSize: 110, fontWeight: 700 }, 'Save this.'),
      el('div', { flexDirection: 'column', marginTop: 50 }, lines.map(([text, c], i) =>
        el('div', { color: colour[c], fontSize: 46, fontWeight: c === 'accent' ? 700 : 400, marginTop: i === 2 || i === 3 || i === 5 ? 40 : 8 }, text),
      )),
      slide.handle ? el('div', { color: FG, fontSize: 36, fontWeight: 700, marginTop: 90 }, `Follow ${slide.handle}`) : el('div', {}, ''),
    ]),
  ]);
}

export async function renderSlides(slides: Slide[]): Promise<Buffer[]> {
  const out: Buffer[] = [];
  for (const [i, slide] of slides.entries()) {
    const svg = await satori(tree(slide, i + 1, slides.length) as never, { width: W, height: H, fonts });
    out.push(await sharp(Buffer.from(svg)).png().toBuffer());
  }
  return out;
}
