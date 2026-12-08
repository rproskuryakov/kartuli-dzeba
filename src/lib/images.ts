/**
 * Resolves an event's `image.file` to an optimisable asset. Astro-only (uses import.meta.glob),
 * so it lives apart from the plain modules the Node tests import.
 */
import type { ImageMetadata } from 'astro';
import type { TbilisiEvent } from '../data/events.ts';

const files = import.meta.glob<{ default: ImageMetadata }>('../assets/events/*.{jpg,jpeg,png,webp,avif}', {
  eager: true,
});

export function eventImage(e: TbilisiEvent): { src: ImageMetadata; alt: string } | undefined {
  if (!e.image) return undefined;
  const mod = files[`../assets/events/${e.image.file}`];
  if (!mod) throw new Error(`Event "${e.id}" names image "${e.image.file}", which is not in src/assets/events/`);
  return { src: mod.default, alt: e.image.alt };
}
