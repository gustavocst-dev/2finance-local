import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { after, mock, test } from 'node:test';
import express from 'express';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), '2finance-routes-'));
const dbFile = path.join(temp, 'database.json');
process.env.TWO_FINANCE_DB_FILE = dbFile;
const { db } = await import('./db.js');
const { apiErrorHandler, apiRouter } = await import('./routes/api.js');
const { assistantChatByUserLimiter, statementParseByUserLimiter } = await import('./rateLimiter.js');
const app = express();
app.use('/api', express.json({ limit: '1mb' }), apiRouter, apiErrorHandler);
const server = app.listen(0, '127.0.0.1');
await new Promise<void>(resolve => server.once('listening', resolve));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
const owner = db.createUser('Validação', 'validacao@example.test', 'Senha fictícia e longa');
const thirdParty = db.createUser('Outra pessoa', 'outra@example.test', 'Senha fictícia e longa');
const account = db.getAccounts(owner.user.id)[0];
const category = db.getCategories(owner.user.id).find(c => c.type === 'expense')!;

after(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
  fs.rmSync(temp, { recursive: true, force: true });
});

function request(method: string, route: string, body?: unknown, token: string | null = owner.token) {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return fetch(base + route, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

test('cadastro rejeita dados de tipo errado e limita tentativas antes de executar scrypt', async () => {
  for (let i = 0; i < 20; i++) {
    assert.equal((await request('POST', '/auth/register', { name: {}, email: [] }, null)).status, 400);
  }
  const blocked = await request('POST', '/auth/register', { name: 'Fictício' }, null);
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get('Retry-After')) > 0);
});

test('rotas financeiras rejeitam coerções e datas inexistentes, sem alterar o banco', async () => {
  const valid = { description: 'Registro de teste', amountCents: 1000, type: 'expense', dueDate: '2028-02-29' };
  const attempts: Array<[string, string, unknown]> = [
    ['POST', '/transactions', { ...valid, dueDate: '2027-02-29' }],
    ['POST', '/transactions', { ...valid, paymentDate: '2026-11-31' }],
    ['POST', '/transactions', { ...valid, amountCents: true }],
    ['POST', '/transactions', { ...valid, amountCents: [1000] }],
    ['POST', '/transactions/installments', { ...valid, totalInstallments: 2.9 }],
    ['POST', '/accounts', { name: 'Conta de teste', initialBalanceCents: [3000] }],
    ['POST', '/accounts', { name: 'Conta de teste', isDefault: 'false' }],
    ['POST', '/caixinhas', { name: 'Reserva de teste', targetAmountCents: 100_000_000_001 }],
    ['POST', '/budgets', { month: '2026-13', categoryId: category.id, plannedAmountCents: 5000 }],
    ['POST', '/budgets', { month: '2026-11', categoryId: category.id, plannedAmountCents: false }],
    ['POST', '/budgets/copy-previous', { currentMonth: '2026-12', previousMonth: '2026-00' }],
    ['PUT', '/auth/profile', { initialMonth: '2026-15' }],
  ];
  const before = fs.readFileSync(dbFile, 'utf8');
  for (const [method, route, body] of attempts) {
    assert.equal((await request(method, route, body)).status, 400, route);
  }
  assert.equal(fs.readFileSync(dbFile, 'utf8'), before);
  for (const route of ['/transactions', '/budgets', '/summary']) {
    assert.equal((await request('GET', `${route}?month=2026-13`)).status, 400);
    assert.equal((await request('GET', `${route}?month=2026-11&month=2026-12`)).status, 400);
  }
  assert.equal((await request('POST', '/transactions', valid)).status, 201);
});

test('resgate maior que o saldo e ação de terceiro não modificam a caixinha', async () => {
  const created = await request('POST', '/caixinhas', {
    name: 'Caixinha de teste', currentBalanceCents: 1000, yieldRule: 'fixed', fixedAnnualRate: 6.25,
  });
  assert.equal(created.status, 201);
  const { caixinha } = await created.json();
  assert.equal(caixinha.fixedAnnualRate, 6.25);
  const route = `/caixinhas/${caixinha.id}/action`;
  const before = fs.readFileSync(dbFile, 'utf8');
  assert.equal((await request('POST', route, { action: 'withdraw', amountCents: 1001, accountId: account.id })).status, 400);
  assert.equal((await request('POST', route, { action: 'withdraw', amountCents: 100 }, thirdParty.token)).status, 404);
  assert.equal(fs.readFileSync(dbFile, 'utf8'), before);
  assert.equal((await request('POST', route, { action: 'withdraw', amountCents: 1000 })).status, 200);
  assert.equal(db.getCaixinhaById(caixinha.id)?.currentBalanceCents, 0);
});

test('operações sensíveis exigem sessão e dados demo exigem confirmação', async () => {
  for (const route of ['/demo/seed', '/assistant/chat', '/assistant/confirm-draft', '/assistant/parse-statement', '/assistant/confirm-batch']) {
    assert.equal((await request('POST', route, {}, null)).status, 401);
  }
  const original = fs.readFileSync(dbFile, 'utf8');
  assert.equal((await request('POST', '/demo/seed', { confirmReplace: 'true' })).status, 400);
  assert.equal(fs.readFileSync(dbFile, 'utf8'), original);
  assert.equal((await request('POST', '/demo/seed', { confirmReplace: true }, thirdParty.token)).status, 200);
  assert.ok(db.getTransactions(thirdParty.user.id, undefined, null, 'me').length > 0);
  assert.ok(db.getTransactions(owner.user.id, '2028-02', null, 'me').length > 0);
});

test('erros de JSON e de execução são respondidos em JSON sem mensagem interna', async () => {
  const invalidJson = await fetch(base + '/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{',
  });
  assert.equal(invalidJson.status, 400);
  assert.equal(typeof (await invalidJson.json()).error, 'string');
  const tooLarge = await request('POST', '/auth/login', { data: 'x'.repeat(1024 * 1024) }, null);
  assert.equal(tooLarge.status, 413);
  assert.equal(typeof (await tooLarge.json()).error, 'string');
  const failure = mock.method(fs, 'renameSync', () => { throw new Error('Detalhe interno fictício'); });
  try {
    const response = await request('POST', '/categories', { name: 'Categoria fictícia', type: 'expense' });
    assert.equal(response.status, 500);
    assert.equal((await response.json()).error, 'Não foi possível concluir a operação.');
  } finally {
    failure.mock.restore();
  }
});

test('chat e extrato rejeitam tamanho excessivo e limitam o consumo por pessoa', async () => {
  assert.equal((await request('POST', '/assistant/chat', { message: 'x'.repeat(8001) })).status, 400);
  assert.equal((await request('POST', '/assistant/parse-statement', { sanitizedText: 'á'.repeat(256_001) })).status, 413);
  for (let i = 0; i < 30; i++) assistantChatByUserLimiter.recordAttempt(owner.user.id);
  for (let i = 0; i < 10; i++) statementParseByUserLimiter.recordAttempt(owner.user.id);
  const blocked = [
    await request('POST', '/assistant/chat', { message: 'Gastei no supermercado' }),
    await request('POST', '/assistant/parse-statement', { sanitizedText: 'Extrato sintético' }),
  ];
  for (const response of blocked) {
    assert.equal(response.status, 429);
    assert.ok(Number(response.headers.get('Retry-After')) > 0);
  }
  const allowed = await request('POST', '/assistant/chat', { message: 'Gastei no supermercado' }, thirdParty.token);
  assert.equal(allowed.status, 200);
});
