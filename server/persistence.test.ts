import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { after, mock, test } from 'node:test';
import express from 'express';
import { createServer as createVite } from 'vite';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), '2finance-persistence-'));
const dbFile = path.join(temp, 'test-db.json');
process.env.TWO_FINANCE_DB_FILE = dbFile;
const { db } = await import('./db.js');
const { apiErrorHandler, apiRouter } = await import('./routes/api.js');
const app = express();
app.use('/api', express.json(), apiRouter, apiErrorHandler);
const server = app.listen(0, '127.0.0.1');
await new Promise<void>(resolve => server.once('listening', resolve));
const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
const owner = db.createUser('Titular fictício', 'persist_titular@example.test', 'Senha de teste fictícia');
const account = db.getAccounts(owner.user.id)[0];
const category = db.getCategories(owner.user.id).find(c => c.type === 'expense')!;

after(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
  fs.rmSync(temp, { recursive: true, force: true });
});

function post(route: string, body: unknown) {
  return fetch(baseUrl + route, {
    method: 'POST',
    headers: { Authorization: `Bearer ${owner.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function runDatabase(file: string, script: string) {
  return spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], {
    env: { ...process.env, TWO_FINANCE_DB_FILE: file },
    encoding: 'utf8',
    timeout: 10_000,
  });
}

test('armazenamento ilegível interrompe a inicialização sem sobrescrever o arquivo', () => {
  for (const malformed of ['{', '{"users":{}}']) {
    const file = path.join(temp, 'corrupted.json');
    fs.writeFileSync(file, malformed);
    const child = runDatabase(file, "await import('./server/db.ts')");
    assert.notEqual(child.status, 0);
    assert.match(child.stderr, /inicialização foi interrompida/);
    assert.equal(fs.readFileSync(file, 'utf8'), malformed);
  }
});

test('uma cópia restaurada carrega registros e sessões sem efeitos no arquivo', () => {
  const restored = path.join(temp, 'restored.json');
  fs.copyFileSync(dbFile, restored);
  const before = fs.readFileSync(restored, 'utf8');
  const child = runDatabase(restored, `
    import { db } from './server/db.ts';
    import assert from 'node:assert/strict';
    const user = db.getUserByEmail('persist_titular@example.test');
    assert.ok(user);
    assert.equal(db.getAccounts(user.id).length, 1);
    assert.equal(db.getUserByToken(${JSON.stringify(owner.token)}).id, user.id);
  `);
  assert.equal(child.status, 0, child.stderr);
  assert.equal(fs.readFileSync(restored, 'utf8'), before);
  assert.equal(fs.statSync(dbFile).mode & 0o777, 0o600);
});

test('falha durante o aporte ou a importação preserva saldo, lançamentos e regras', async () => {
  const created = await post('/caixinhas', { name: 'Reserva fictícia', currentBalanceCents: 7000 });
  assert.equal(created.status, 201);
  const { caixinha } = await created.json();
  const before = fs.readFileSync(dbFile, 'utf8');
  const origin = db.getTransactions(owner.user.id, undefined, null, 'me').length;
  const item = { date: '2026-11-08', cleanMerchant: 'Comércio fictício', amountCents: 1200, type: 'expense', categoryId: category.id };
  const data = { accountId: account.id, requestId: 'lote-ficticio-para-retry', items: [item, { ...item, cleanMerchant: 'Outro comércio' }] };
  const broken = mock.method(fs, 'renameSync', () => { throw new Error('Falha de gravação simulada'); });
  try {
    assert.equal((await post(`/caixinhas/${caixinha.id}/action`, { action: 'deposit', amountCents: 3100, accountId: account.id })).status, 500);
    assert.equal(db.getCaixinhaById(caixinha.id)?.currentBalanceCents, 7000);
    assert.equal((await post('/assistant/confirm-batch', data)).status, 500);
    assert.equal(db.getTransactions(owner.user.id, undefined, null, 'me').length, origin);
    assert.equal(db.getCategoryRules(owner.user.id).length, 0);
    assert.equal(fs.readFileSync(dbFile, 'utf8'), before);
    assert.ok(fs.readdirSync(temp).every(name => !name.includes('.tmp.')));
  } finally {
    broken.mock.restore();
  }
  const rename = mock.method(fs, 'renameSync');
  try {
    const approved = await post('/assistant/confirm-batch', data);
    assert.equal(approved.status, 200);
    assert.equal((await approved.json()).count, 2);
    assert.equal(rename.mock.callCount(), 1);
    assert.equal((await post('/assistant/confirm-batch', data)).status, 200);
    assert.equal(rename.mock.callCount(), 1);
  } finally {
    rename.mock.restore();
  }
});

test('falha em escrita simples ou na demonstração não confirma alterações', async () => {
  const before = fs.readFileSync(dbFile, 'utf8');
  const accountCount = db.getAccounts(owner.user.id).length;
  const transactionCount = db.getTransactions(owner.user.id, undefined, null, 'me').length;
  const broken = mock.method(fs, 'renameSync', () => { throw new Error('Falha de gravação simulada'); });
  try {
    assert.equal((await post('/accounts', { name: 'Conta fictícia' })).status, 500);
    assert.equal((await post('/demo/seed', { confirmReplace: true })).status, 500);
    assert.equal(db.getAccounts(owner.user.id).length, accountCount);
    assert.equal(db.getTransactions(owner.user.id, undefined, null, 'me').length, transactionCount);
    assert.equal(fs.readFileSync(dbFile, 'utf8'), before);
  } finally {
    broken.mock.restore();
  }
});

test('aportes concorrentes no mesmo processo preservam os valores e os lançamentos', async () => {
  const created = await post('/caixinhas', { name: 'Aportes fictícios', currentBalanceCents: 0 });
  assert.equal(created.status, 201);
  const { caixinha } = await created.json();
  const responses = await Promise.all(Array.from({ length: 12 }, () =>
    post(`/caixinhas/${caixinha.id}/action`, { action: 'deposit', amountCents: 1000, accountId: account.id })
  ));
  assert.ok(responses.every(response => response.status === 200));
  assert.equal(db.getCaixinhaById(caixinha.id)?.currentBalanceCents, 12_000);
  const persisted = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
  assert.equal(persisted.caixinhas.find((item: { id: string }) => item.id === caixinha.id).currentBalanceCents, 12_000);
  const transfers = persisted.transactions.filter((item: { description: string }) => item.description === 'Aporte: Aportes fictícios');
  assert.equal(transfers.length, 12);
});

test('prévia Vite veta o acesso ao armazenamento e ao código do servidor', async () => {
  const dataDir = path.join(process.cwd(), 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const fixture = fs.mkdtempSync(path.join(dataDir, 'persistence-fixture-'));
  fs.writeFileSync(path.join(fixture, 'dummy.json'), '{"marker":"local-fixture"}');
  const vite = await createVite({ server: { middlewareMode: true, hmr: false, watch: null } });
  const preview = express();
  preview.use(vite.middlewares);
  const listener = preview.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => listener.once('listening', resolve));
  try {
    const url = `http://127.0.0.1:${(listener.address() as AddressInfo).port}`;
    const data = await fetch(`${url}/data/${path.basename(fixture)}/dummy.json`);
    assert.equal(data.status, 403);
    assert.doesNotMatch(await data.text(), /local-fixture/);
    assert.equal((await fetch(`${url}/server.ts`)).status, 403);
    const index = await fetch(url);
    assert.equal(index.status, 200);
  } finally {
    await new Promise<void>(resolve => listener.close(() => resolve()));
    await vite.close();
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});
