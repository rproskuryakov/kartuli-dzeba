// The submission form: posts JSON to the Worker (`data-api`) and shows its per-field errors.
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
  statusEl!.textContent = 'Sending…';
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
      form.innerHTML = '<p class="submit-done" role="status">Thank you! We will review your event and list it if it fits.</p>';
      return;
    }
    if (body.errors) showErrors(body.errors);
    statusEl!.textContent = body.error ?? 'Something went wrong. Please try again.';
  } catch {
    statusEl!.textContent = 'Could not reach the server. Please try again.';
  } finally {
    button.disabled = false;
  }
});
