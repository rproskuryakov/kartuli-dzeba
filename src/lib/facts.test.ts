import assert from 'node:assert/strict';
import { test } from 'node:test';
import { factLines } from './facts.ts';
import { bookingLabel } from './format.ts';

test('each fact gets its own line', () => {
  assert.equal(
    factLines('Age: 5+ Genre: Musical Assistant Director: Inga Synopsis: A wolf.'),
    'Age: 5+\nGenre: Musical\nAssistant Director: Inga\nSynopsis: A wolf.',
  );
});

test('prose that mentions one label stays as written', () => {
  const text = 'A workshop for children. Age: 3+ and up.';
  assert.equal(factLines(text), text);
});

test('the booking button says what the link does', () => {
  const link = (url: string) => ({ kind: 'tickets' as const, url });
  assert.deepEqual(bookingLabel(link('https://tkt.ge/en/show/1'), 30), { key: 'book.on', site: 'tkt.ge' });
  assert.deepEqual(bookingLabel(link('https://biletebi.ge/x'), 0), { key: 'book.site' });
  assert.deepEqual(bookingLabel(link('https://events.tbiliseli.com/x'), null), { key: 'book.site' });
  assert.deepEqual(bookingLabel({ kind: 'registration', url: 'https://x.ge' }, 0), { key: 'book.registration' });
});
