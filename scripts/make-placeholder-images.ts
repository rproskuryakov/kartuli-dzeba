/**
 * Draws placeholder artwork for every fixture event into src/assets/events/<id>.jpg:
 * layered hills and a row of old-town houses, tinted by the event's category, with a night
 * version for events that start in the evening. Deterministic: the same id gives the same picture.
 *
 * Run with `npm run images:placeholders`. Existing files are kept unless --force is passed,
 * so real photos dropped into that folder are never overwritten.
 */
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { EVENTS, type Category, type TbilisiEvent } from '../src/data/events.ts';

const OUT = join(import.meta.dirname, '..', 'src', 'assets', 'events');
const W = 1200;
const H = 750;
const force = process.argv.includes('--force');

const HUE: Record<Category, number> = {
  nightlife: 260, music: 210, theatre: 350, art: 20, drinks: 340, food: 35,
  market: 80, outdoors: 150, family: 320, film: 200, comedy: 45, talks: 190, lecture: 230, tour: 120,
};

function random(seed: string): () => number {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hsl = (h: number, s: number, l: number) => `hsl(${h} ${s}% ${l}%)`;

function hill(rand: () => number, base: number, amp: number): string {
  const f1 = 1 + rand() * 2;
  const f2 = 3 + rand() * 4;
  const p1 = rand() * Math.PI * 2;
  const p2 = rand() * Math.PI * 2;
  const points: string[] = [];
  for (let x = 0; x <= W; x += 20) {
    const t = (x / W) * Math.PI;
    const y = base - amp * (Math.sin(t * f1 + p1) * 0.7 + Math.sin(t * f2 + p2) * 0.3);
    points.push(`${x},${y.toFixed(1)}`);
  }
  return `M0,${H} L${points.join(' L')} L${W},${H} Z`;
}

function houses(rand: () => number, baseline: number, wall: string, lit: string, night: boolean): string {
  const out: string[] = [];
  let x = 40 + rand() * 80;
  while (x < W - 60) {
    const w = 70 + rand() * 70;
    const h = 90 + rand() * 120;
    const top = baseline - h;
    out.push(`<rect x="${x}" y="${top}" width="${w}" height="${h + 40}" fill="${wall}"/>`);
    // roof
    out.push(`<path d="M${x - 6},${top} L${x + w / 2},${top - 18 - rand() * 14} L${x + w + 6},${top} Z" fill="${wall}"/>`);
    // windows, some lit at night
    for (let wy = top + 18; wy < baseline - 20; wy += 34) {
      for (let wx = x + 12; wx < x + w - 18; wx += 24) {
        const on = night ? rand() < 0.45 : rand() < 0.15;
        out.push(`<rect x="${wx}" y="${wy}" width="10" height="16" rx="2" fill="${on ? lit : 'rgb(0 0 0 / 0.18)'}"/>`);
      }
    }
    // a wooden balcony on some houses
    if (rand() < 0.5) {
      const by = top + h * 0.45;
      out.push(`<rect x="${x - 8}" y="${by}" width="${w + 16}" height="6" fill="rgb(0 0 0 / 0.25)"/>`);
      for (let bx = x - 6; bx < x + w + 8; bx += 9) {
        out.push(`<rect x="${bx}" y="${by + 6}" width="2" height="20" fill="rgb(0 0 0 / 0.2)"/>`);
      }
    }
    x += w + 12 + rand() * 50;
  }
  return out.join('');
}

function svg(e: TbilisiEvent): string {
  const rand = random(e.id);
  const hue = HUE[e.categories[0]];
  const hour = new Date(Date.parse(e.start) + 4 * 3_600_000).getUTCHours();
  const night = hour >= 19 || hour < 5;

  const sky = night ? hsl(hue, 35, 16) : hsl(hue, 45, 88);
  const skyLow = night ? hsl(hue, 30, 28) : hsl((hue + 30) % 360, 55, 94);
  const far = night ? hsl(hue, 22, 24) : hsl(hue, 25, 74);
  const mid = night ? hsl(hue, 20, 19) : hsl(hue, 22, 62);
  const near = night ? hsl(hue, 18, 12) : hsl(hue, 22, 46);
  const wall = night ? hsl(hue, 15, 22) : hsl((hue + 20) % 360, 30, 84);
  const lit = 'hsl(45 95% 70%)';
  const orb = night ? 'hsl(50 40% 92%)' : hsl((hue + 40) % 360, 80, 97);

  const cx = 150 + rand() * (W - 300);
  const cy = 110 + rand() * 120;
  const r = 50 + rand() * 40;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${sky}"/><stop offset="1" stop-color="${skyLow}"/>
    </linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#sky)"/>
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="${orb}" opacity="${night ? 0.9 : 0.85}"/>
    <path d="${hill(rand, 380, 70)}" fill="${far}"/>
    <path d="${hill(rand, 480, 50)}" fill="${mid}"/>
    ${houses(rand, 600, wall, lit, night)}
    <path d="${hill(rand, 640, 35)}" fill="${near}"/>
  </svg>`;
}

mkdirSync(OUT, { recursive: true });
let written = 0;
for (const e of EVENTS) {
  if (!e.image || !('file' in e.image)) continue;
  const file = join(OUT, e.image.file);
  if (existsSync(file) && !force) continue;
  await sharp(Buffer.from(svg(e))).jpeg({ quality: 82, mozjpeg: true }).toFile(file);
  written++;
}
console.log(`Wrote ${written} placeholder image(s) to ${OUT}`);
