// The submission form: posts JSON to the Worker (`data-api`) and shows its per-field errors.
// The Worker's own messages are English; the ones written here follow the interface language.
import './i18n.ts';
import { t } from '../lib/i18n.ts';

const form = document.querySelector<HTMLFormElement>('#submit-form');
const statusEl = document.querySelector<HTMLElement>('#submit-status');

function showErrors(errors: Record<string, string>) {
  let first: HTMLElement | null = null;
  for (const el of form!.querySelectorAll<HTMLElement>('.field-error')) {
    const name = el.dataset.for!;
    const message = errors[name] ?? '';
    el.textContent = message;
    const input = form!.elements.namedItem(name) as HTMLElement | null;
    input?.toggleAttribute('aria-invalid', Boolean(message));
    if (message && !first) first = input;
  }
  first?.focus();
}

form?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
  showErrors({});
  button.disabled = true;
  statusEl!.textContent = t('submit.sending');
  try {
    const res = await fetch(form.dataset.api!, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(Object.fromEntries(new FormData(form))),
      signal: AbortSignal.timeout(15000),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string; errors?: Record<string, string> };
    if (res.ok) {
      form.reset();
      statusEl!.textContent = '';
      form.innerHTML = `<p class="submit-done" role="status">${t('submit.done')}</p>`;
      return;
    }
    if (body.errors) showErrors(body.errors);
    statusEl!.textContent = body.error ?? t('submit.error');
  } catch {
    statusEl!.textContent = t('submit.unreachable');
  } finally {
    button.disabled = false;
  }
});
