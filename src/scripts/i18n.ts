/**
 * Switches the page's interface language. The server renders English; this reads the saved choice,
 * rewrites every element that carries a `data-i18n*` attribute, and does it again when the visitor
 * picks another language (then fires `langchange` so scripts can redraw what they built).
 *
 *   data-i18n="key"            the element's text; `data-n` picks a plural form, `data-time` (an ISO
 *                              time) fills {time}, and `data-p-<name>` fills {name}
 *   data-i18n-attr="a:key;b:key"  the same for attributes (aria-label, placeholder, title)
 *   data-fmt="day|long|meta" data-iso   a date written in the current language (`meta`: a card's date line,
 *                              with `data-end` and `data-place`;
 *                              `until`: "Until 15 Jan", from the last day)
 */
import { cardMeta, dayLabel } from '../lib/format.ts';
import { dtf, getLang, isLang, LANG_STORAGE_KEY, savedLang, setLang, t, tn, type Lang } from '../lib/i18n.ts';

function storage(): Storage | undefined {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
}

function paramsOf(el: HTMLElement): Record<string, string> {
  const params: Record<string, string> = {};
  for (const [name, value] of Object.entries(el.dataset)) {
    if (/^p[A-Z]/.test(name) && value !== undefined) params[name[1]!.toLowerCase() + name.slice(2)] = value;
  }
  if (el.dataset.time) {
    params.time = dtf({ weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
      new Date(el.dataset.time),
    );
  }
  return params;
}

function text(el: HTMLElement, key: string): string {
  const params = paramsOf(el);
  return el.dataset.n !== undefined ? tn(key, Number(el.dataset.n), params) : t(key, params);
}

/** Writes the current language into everything under `root`. */
export function applyDom(root: ParentNode = document): void {
  document.documentElement.lang = getLang();
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n]')) el.textContent = text(el, el.dataset.i18n!);
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n-attr]')) {
    for (const pair of el.dataset.i18nAttr!.split(';')) {
      const [attr, key] = pair.split(':');
      if (attr && key) el.setAttribute(attr, text(el, key));
    }
  }
  for (const el of root.querySelectorAll<HTMLElement>('[data-fmt]')) {
    const iso = el.dataset.iso!;
    if (el.dataset.fmt === 'long') {
      el.textContent = dtf({ weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
    } else if (el.dataset.fmt === 'until') {
      el.textContent = t('time.until', { date: dtf({ day: 'numeric', month: 'short' }).format(new Date(iso)) });
    } else if (el.dataset.fmt === 'meta') {
      el.textContent = cardMeta({ start: iso, end: el.dataset.end, allDay: el.dataset.allday === '1' }, el.dataset.place ?? '');
    } else {
      el.textContent = `${dayLabel(iso)}, `;
    }
  }
}

/** Changes the language, remembers it, and lets the page redraw. */
export function switchLang(lang: Lang): void {
  if (!isLang(lang)) return;
  setLang(lang);
  try {
    storage()?.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // Blocked storage: the choice holds for this visit only.
  }
  applyDom();
  document.dispatchEvent(new CustomEvent('langchange', { detail: lang }));
}

// On load: the saved language, before any other script draws anything.
setLang(savedLang(storage()));
if (getLang() !== 'en') applyDom();
