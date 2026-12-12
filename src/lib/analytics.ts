// Thin wrapper over the PostHog global that Analytics.astro installs. A no-op when analytics is
// off (no key at build time), blocked by the visitor's browser, or running under Node tests.
type PostHog = { capture: (name: string, props?: Record<string, unknown>) => void };

export function track(name: string, props?: Record<string, unknown>): void {
  try {
    (globalThis as { posthog?: PostHog }).posthog?.capture(name, props);
  } catch {
    // Analytics must never break the page.
  }
}

/**
 * Tracks clicks on links marked `data-track="<event name>"`, with `data-ev` (the event's id),
 * `data-kind` and `data-from`. Delegated, so links the script draws later count too, and middle
 * clicks count as well.
 */
export function trackLinks(root: Document): void {
  const onClick = (e: MouseEvent) => {
    if (e.button > 1) return; // a right click only opens the menu
    const link = (e.target as Element).closest<HTMLElement>('[data-track]');
    if (!link) return;
    const { track: name, ev, kind, from } = link.dataset;
    track(name!, { event_id: ev, kind, from });
  };
  root.addEventListener('click', onClick);
  root.addEventListener('auxclick', onClick);
}
