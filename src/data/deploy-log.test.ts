/** Runs only with TEST_DATABASE_URL (e.g. the local Docker database); works in a schema of its own and drops it. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { logDeploy, type PagesFile } from './deploy-log.ts';

const url = process.env.TEST_DATABASE_URL;
const ev = (id: string, day: number, aliases?: string[]) => ({ id, title: id, sessions: [`2026-12-${day}T19:00:00+04:00`], aliases });
const file = (day: number, events: PagesFile['events'], demo = false): PagesFile => ({ builtAt: `2026-12-${day}T00:00:00.000Z`, demo, ended: 0, landing: ['/category/art/'], events });

test('demo data is refused', async () => {
  await assert.rejects(logDeploy(async () => ({ rows: [] }), file(10, [], true)), /demo/);
});

test('deploys are logged once, with what was added, expired and withdrawn', { skip: !url }, async () => {
  const { default: pg } = await import('pg');
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query('CREATE SCHEMA deploy_log_test');
    await c.query('SET search_path = deploy_log_test');
    const log = (f: PagesFile) => logDeploy((sql, params) => c.query(sql, params), f);
    const counts = (r: Record<string, unknown> | null) => r && [r.events, r.aliases, r.added, r.expired, r.withdrawn];
    assert.deepEqual(counts(await log(file(10, [ev('a', 11), ev('b', 20, ['b2']), ev('c', 25)]))), [3, 1, 3, 0, 0]);
    assert.deepEqual(counts(await log(file(12, [ev('b', 21), ev('d', 25)]))), [2, 0, 1, 1, 1]);
    assert.equal(await log(file(12, [])), null);
    assert.equal(await log(file(11, [])), null);
    const { rows } = await c.query("SELECT id, canonical, cardinality(sessions) AS n, first_listed < last_listed AS kept FROM site_pages WHERE id LIKE 'b%' ORDER BY id");
    assert.deepEqual(rows, [{ id: 'b', canonical: 'b', n: 2, kept: true }, { id: 'b2', canonical: 'b', n: 1, kept: false }]);
  } finally {
    await c.query('ROLLBACK').catch(() => {});
    await c.query('DROP SCHEMA IF EXISTS deploy_log_test CASCADE');
    await c.end();
  }
});
