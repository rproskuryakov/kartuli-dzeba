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
