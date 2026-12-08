import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import express from 'express';

assert.ok(process.env.TWO_FINANCE_TEST_DATABASE_URL, 'Informe uma instância PostgreSQL descartável.');
const url = new URL(process.env.TWO_FINANCE_TEST_DATABASE_URL);
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && url.pathname === '/twofinance_test');
process.env.TWO_FINANCE_STORAGE = 'postgres';
process.env.TWO_FINANCE_LOCAL_POSTGRES = '1';

const { createPostgresPool, checkPostgres, postgresRequests } = await import('./postgres.js');
const { apiRouter, apiErrorHandler } = await import('./routes/api.js');
const migration = await readFile(new URL('../supabase/migrations/202612020001_private_storage.sql', import.meta.url), 'utf8');
const runtimeAccess = await readFile(new URL('../supabase/runtime-access.sql', import.meta.url), 'utf8');

test('persistência PostgreSQL com dois servidores e banco descartável', async t => {
  const folder = await mkdtemp(join(tmpdir(), '2finance-pg-test-'));
  const file = join(folder, 'legacy.json');
  const pool = createPostgresPool(url.href);
  const secondPool = createPostgresPool(url.href);
  t.after(async () => {
    await Promise.all([pool.end(), secondPool.end()]);
    await rm(folder, { recursive: true, force: true });
  });
  const sourceEnv = { ...process.env, TWO_FINANCE_STORAGE: 'json', TWO_FINANCE_DB_FILE: file };
  const legacy = 'b'.repeat(64);
  const password = 'Senha exclusivamente fictícia';
  const fixture = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', `
    import { db } from './server/db.ts';
    db.createUser('Titular', 'titular@example.test', ${JSON.stringify(password)}, 'titular');
  `], { env: sourceEnv, encoding: 'utf8' });
  assert.equal(fixture.status, 0, fixture.stderr);
  const original = JSON.parse(await readFile(file, 'utf8'));
  const ownerId = original.users[0].id;
  original.sessions = [{ token: legacy, userId: ownerId, expiresAt: '2099-01-01T00:00:00Z' }];
  await writeFile(file, JSON.stringify(original));
  function importer(flag?: string) {
    return spawnSync(process.execPath, ['--import', 'tsx', 'scripts/import-postgres.ts', file, ...(flag ? [flag] : [])], {
      env: { ...process.env, TWO_FINANCE_DATABASE_URL: url.href },
      encoding: 'utf8',
      timeout: 10_000,
    });
  }

  await t.test('migração privada, preservação integral e recusa de sobrescrita', async () => {
    await assert.rejects(checkPostgres(pool));
    await pool.query(migration);
    await assert.rejects(checkPostgres(pool), /ainda não inicializado/);
    const dryRun = importer();
    assert.equal(dryRun.status, 0, dryRun.stderr);
    await assert.rejects(checkPostgres(pool), /ainda não inicializado/);
    const imported = importer('--apply');
    assert.equal(imported.status, 0, imported.stderr);
    await checkPostgres(pool);
    assert.equal(importer('--verify').status, 0);
    assert.equal(importer('--apply').status, 1);
    assert.equal(importer('--verify').status, 0);
    assert.equal(await readFile(file, 'utf8'), JSON.stringify(original));
    const { rows: [row] } = await pool.query('SELECT payload FROM twofinance_private.app_state');
    const { sessions, ...rest } = row.payload;
    const { sessions: _legacySessions, ...originalRest } = original;
    assert.deepEqual(rest, originalRest);
    assert.deepEqual(sessions, [{ userId: ownerId, expiresAt: original.sessions[0].expiresAt,
      tokenHash: createHash('sha256').update(legacy).digest('hex') }]);
    await assert.rejects(pool.query("UPDATE twofinance_private.app_state SET payload = '{}'::jsonb"));
    assert.equal((await pool.query("SELECT relrowsecurity FROM pg_class WHERE oid='twofinance_private.app_state'::regclass")).rows[0].relrowsecurity, true);
    await pool.query('CREATE ROLE twofinance_app NOLOGIN');
    await pool.query(runtimeAccess);
    const client = await pool.connect();
    try {
      await client.query('SET ROLE twofinance_app');
      assert.equal((await client.query('SELECT payload FROM twofinance_private.app_state FOR UPDATE')).rowCount, 1);
      assert.equal((await client.query('UPDATE twofinance_private.app_state SET payload = payload')).rowCount, 1);
      await assert.rejects(client.query('DELETE FROM twofinance_private.app_state'), { code: '42501' });
      await assert.rejects(client.query('INSERT INTO twofinance_private.app_state (payload) SELECT payload FROM twofinance_private.app_state'), { code: '42501' });
    } finally {
      await client.query('RESET ROLE');
      client.release();
    }
  });

  async function start(database: typeof pool) {
    const app = express();
    app.use('/api', express.json(), postgresRequests(database), apiRouter, apiErrorHandler);
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
    const { port } = server.address() as AddressInfo;
    return async (route: string, token?: string, body?: object, method = body ? 'POST' : 'GET') => {
      const response = await fetch(`http://127.0.0.1:${port}/api${route}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(8_000),
      });
      return { status: response.status, body: await response.json() };
    };
  }

  const first = await start(pool);
  const second = await start(secondPool);
  const register = (server: typeof first, name: string) =>
    server('/auth/register', undefined, { name, email: `${name}@example.test`, password });
  let partner: string;
  let outsider: string;
  await t.test('sessão legada, concorrência e autorização do espaço', async () => {
    assert.equal((await second('/auth/me', legacy)).body.user.id, ownerId);
    const accounts = await Promise.all([register(first, 'parceiro'), register(second, 'terceiro')]);
    assert.deepEqual(accounts.map(account => account.status), [201, 201]);
    [partner, outsider] = accounts.map(account => account.body.token);
    const duplicate = await Promise.all([register(first, 'duplicado'), register(second, 'duplicado')]);
    assert.deepEqual(duplicate.map(account => account.status).sort(), [201, 409]);
    const { body, status } = await first('/spaces/create', legacy, { name: 'Espaço fictício' });
    assert.equal(status, 201);
    assert.equal((await second('/spaces/join', partner, { inviteCode: body.space.inviteCode })).status, 200);
    assert.equal((await first('/spaces/current', partner)).body.space.id, body.space.id);
    assert.equal((await second('/spaces/current', outsider)).body.space, null);
  });

  await t.test('falha na gravação retorna erro e permite retentar sem dados parciais', async () => {
    await pool.query(`ALTER TABLE twofinance_private.app_state ADD CONSTRAINT test_reject_registration
      CHECK (NOT jsonb_path_exists(payload, '$.users[*] ? (@.email == "retentar@example.test")'))`);
    try {
      assert.equal((await register(first, 'retentar')).status, 503);
    } finally {
      await pool.query('ALTER TABLE twofinance_private.app_state DROP CONSTRAINT test_reject_registration');
    }
    assert.equal((await register(second, 'retentar')).status, 201);
  });

  await t.test('confirmações financeiras concorrentes são idempotentes', async () => {
    const { body: { accounts } } = await first('/accounts', legacy);
    const { body: { categories } } = await second('/categories', legacy);
    const req = {
      requestId: randomBytes(10).toString('hex'), accountId: accounts[0].id,
      items: [{ date: '2026-11-12', cleanMerchant: 'Comércio fictício', amountCents: 530,
        type: 'expense', categoryId: categories.find((item: { type: string }) => item.type === 'expense').id }],
    };
    const results = await Promise.all([first('/assistant/confirm-batch', legacy, req), second('/assistant/confirm-batch', legacy, req)]);
    assert.deepEqual(results.map(result => result.status), [200, 200]);
    assert.equal(results[0].body.transactions[0].id, results[1].body.transactions[0].id);
    const { body: { transactions } } = await second('/transactions?month=2026-11&viewMode=me', legacy);
    assert.equal(transactions.length, 1);
  });

  await t.test('confirmação no chat grava e uma retentativa em outra conexão devolve o mesmo lançamento', async () => {
    const input = { selectedMonth: '2026-11', viewMode: 'me' };
    const draft = await first('/assistant/chat', legacy, { ...input, message: 'gastei 20 no supermercado hoje' });
    assert.equal(draft.body.status, 'needs_confirmation');
    const request = { ...input, message: 'confirmar', requestId: 'chat-confirmacao-ficticia' };
    const stored = await first('/assistant/chat', legacy, request);
    assert.equal(stored.body.actionTaken, 'registered_transaction');
    const repeated = await second('/assistant/chat', legacy, request);
    assert.equal(repeated.body.createdTransaction.id, stored.body.createdTransaction.id);
    assert.equal((await first('/auth/logout', legacy, {})).status, 200);
    assert.equal((await second('/auth/me', legacy)).status, 401);
    assert.equal((await second('/auth/me', partner)).status, 200);
  });
});
