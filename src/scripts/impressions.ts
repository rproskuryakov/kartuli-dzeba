/**
 * Counts an event as seen by the usual rule for display ads: at least half of its card or row on
 * screen for one second without a break. An event counts once per page load in each place it appears.
 * One behind an open sheet or the phone preview, or in a background tab, is not on screen.
 */
const SHARE = 0.5;
const SEEN_MS = 1000;
/** How often a waiting element is looked at again. */
const STEP_MS = 250;

/** Whether half of the element shows, within the window and any panel or strip that scrolls it, uncovered. */
function onScreen(el: HTMLElement): boolean {
  if (document.visibilityState !== 'visible') return false;
  const box = el.getBoundingClientRect();
  let [left, top, right, bottom] = [Math.max(box.left, 0), Math.max(box.top, 0), Math.min(box.right, innerWidth), Math.min(box.bottom, innerHeight)];
  for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
    if (getComputedStyle(up).overflow === 'visible') continue;
    const clip = up.getBoundingClientRect();
    left = Math.max(left, clip.left);
    top = Math.max(top, clip.top);
    right = Math.min(right, clip.right);
    bottom = Math.min(bottom, clip.bottom);
  }
  if (right <= left || bottom <= top) return false;
  if ((right - left) * (bottom - top) < SHARE * box.width * box.height) return false;
  return el.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2));
}

interface Watched {
  /** The event and the place it is shown in; the same key is counted once. */
  key: string;
  onSeen: () => void;
}

const watched = new WeakMap<Element, Watched>();
const seen = new Set<string>();
const timers = new Map<Element, ReturnType<typeof setInterval>>();

function stop(el: Element) {
  clearInterval(timers.get(el));
  timers.delete(el);
}

// The observer only wakes the check up, so nothing runs for what is off screen.
const observer = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    const el = target as HTMLElement;
    const { key, onSeen } = watched.get(el)!;
    stop(el);
    if (!isIntersecting) continue;
    if (seen.has(key)) {
      observer.unobserve(el);
      continue;
    }
    let since: number | undefined;
    const check = () => {
      if (!onScreen(el)) since = undefined;
      else if (since === undefined) since = performance.now();
      else if (performance.now() - since >= SEEN_MS) {
        stop(el);
        observer.unobserve(el);
        if (seen.has(key)) return;
        seen.add(key);
        onSeen();
      }
    };
    check();
    timers.set(el, setInterval(check, STEP_MS));
  }
});

/** Calls `onSeen` once the element has been seen, unless `key` already was on this page load. */
export function watchImpression(el: HTMLElement, key: string, onSeen: () => void): void {
  if (seen.has(key)) return;
  watched.set(el, { key, onSeen });
  observer.observe(el);
}
