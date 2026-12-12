import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSubmitHandler, validateSubmission, type SubmitDeps } from './submit.ts';

const NOW = new Date('2026-12-10T12:00:00Z');
const good = { title: ' Jazz  night ', date: '2026-12-20', time: '21:00', venue: 'Kvarts', email: 'a@b.ge' };

function setup(over: Partial<SubmitDeps> = {}, reply = () => new Response('{}')) {
  const sent: { url: string; init: RequestInit }[] = [];
  const handler = createSubmitHandler({
    now: () => NOW,
    sanity: { projectId: 'p', dataset: 'd', token: 'secret', fetch: async (url, init) => (sent.push({ url: String(url), init: init! }), reply()) },
    ...over,
  });
  return { handler, sent };
}
const post = (body: unknown) => new Request('http://w/api/submit', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });

test('validation normalises and converts Tbilisi time to UTC', () => {
  const r = validateSubmission({ ...good, link: 'https://x.ge/e', description: 'a\n\n\n\nb' }, NOW);
  assert.ok(r.ok);
  assert.equal(r.value.title, 'Jazz night');
  assert.equal(r.value.start, '2026-12-20T17:00:00.000Z');
  assert.equal(r.value.description, 'a\n\nb');
});

test('validation reports each bad field', () => {
  const r = validateSubmission({ title: '', date: '2026-12-01', time: '', venue: 'x'.repeat(200), email: 'nope', link: 'javascript:alert(1)' }, NOW);
  assert.ok(!r.ok);
  assert.deepEqual(Object.keys(r.errors).sort(), ['email', 'link', 'time', 'title', 'venue']);
  const past = validateSubmission({ ...good, date: '2026-12-01' }, NOW);
  assert.ok(!past.ok && past.errors.date);
});

test('a valid submission is created in Sanity with the token, as an eventSubmission', async () => {
  const { handler, sent } = setup();
  const res = await handler(post(good));
  assert.equal(res.status, 200);
  assert.match(sent[0]!.url, /^https:\/\/p\.api\.sanity\.io\/v.*\/data\/mutate\/d$/);
  assert.equal((sent[0]!.init.headers as Record<string, string>).authorization, 'Bearer secret');
  const doc = JSON.parse(sent[0]!.init.body as string).mutations[0].create;
  assert.equal(doc._type, 'eventSubmission');
  assert.match(doc._id, /^submission\./); // a dotted id is private in a public dataset
  assert.equal(doc.status, 'new');
  assert.equal(doc.contactEmail, 'a@b.ge');
});

test('invalid input is 422 and nothing is stored', async () => {
  const { handler, sent } = setup();
  const res = await handler(post({ ...good, title: '' }));
  assert.equal(res.status, 422);
  assert.ok(((await res.json()) as { errors: object }).errors);
  assert.equal(sent.length, 0);
});

test('the honeypot looks like success but stores nothing', async () => {
  const { handler, sent } = setup();
  assert.equal((await handler(post({ ...good, website: 'http://spam' }))).status, 200);
  assert.equal(sent.length, 0);
});

test('no token: 503. Sanity failure: 502 without leaking details. Bad method, path, size, JSON', async () => {
  assert.equal((await setup({ sanity: undefined }).handler(post(good))).status, 503);
  assert.equal((await setup({}, () => new Response('no', { status: 401 })).handler(post(good))).status, 502);
  const { handler } = setup();
  assert.equal((await handler(new Request('http://w/api/submit'))).status, 405);
  assert.equal((await handler(new Request('http://w/other', { method: 'POST' }))).status, 404);
  assert.equal((await handler(post('x'.repeat(9000)))).status, 413);
  assert.equal((await handler(post('{nope'))).status, 400);
});

test('CORS: preflight and allowed origin header', async () => {
  const { handler } = setup({ allowedOrigin: 'https://site.example' });
  const pre = await handler(new Request('http://w/api/submit', { method: 'OPTIONS' }));
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), 'https://site.example');
});
