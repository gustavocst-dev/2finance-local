import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import express from 'express';
import type { PlanView } from '../src/types/planning.js';

const directory = fs.mkdtempSync(path.join(os.tmpdir(), '2finance-planning-'));
const filename = path.join(directory, 'database.json');
process.env.TWO_FINANCE_DB_FILE = filename;
process.env.TWO_FINANCE_STORAGE = 'json';
const { db } = await import('./db.js');
const { apiRouter, apiErrorHandler } = await import('./routes/api.js');
const { formatFriendlyDate } = await import('../src/utils/date.js');
const app = express();
app.use(express.json());
app.use('/api', apiRouter, apiErrorHandler);
const server = app.listen(0, '127.0.0.1');
let base: string;
const makeUser = (name: string) => db.createUser(name, `${name}@example.test`, 'senha-ficticia-da-suite', name);
const owner = makeUser('titular');
const partner = makeUser('parceira');
const outsider = makeUser('terceira');

before(async () => {
  if (!server.listening) await new Promise(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

after(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
  fs.rmSync(directory, { recursive: true, force: true });
});

async function request(route: string, token: string, method = 'GET', body?: object, expected = 200) {
  const response = await fetch(base + route, {
    method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  assert.equal(response.status, expected);
  return response.json();
}

const payload = { name: 'Apto fictício', type: 'property', budgetCents: 50_000_000, downPaymentCents: 100_000 };
async function createPlan(data = payload, token = owner.token, shared = false) {
  const requestId = randomUUID();
  const route = `/planning/${requestId}${shared ? '?viewMode=shared' : ''}`;
  const requestBody = { ...data, create: true };
  const { plan } = await request(route, token, 'PUT', requestBody, 201);
  assert.equal((await request(route, token, 'PUT', requestBody)).plan.id, plan.id);
  return plan as PlanView;
}

test('imóvel pessoal, edição, parcelas personalizadas, baixa e origem financeira única', async () => {
  const plan = await createPlan();
  const route = `/planning/${plan.id}`;
  const { plan: edited } = await request(route, owner.token, 'PUT', { ...payload, name: 'Imóvel editado' });
  assert.equal(edited.name, 'Imóvel editado');
  const first = { kind: 'monthly', requestId: randomUUID(), description: 'Primeira série', amountCents: 14_600, count: 5, dueDate: '2027-01-31' };
  const { plan: withFirst } = await request(route + '/commitments', owner.token, 'POST', first, 201);
  assert.equal(withFirst.commitments.length, 5);
  assert.equal(withFirst.commitments[1].transaction.dueDate, '2027-02-28');
  assert.equal(withFirst.commitments[2].transaction.dueDate, '2027-03-31');
  const { plan: all } = await request(route + '/commitments', owner.token, 'POST', {
    ...first, requestId: randomUUID(), description: 'Segunda série', count: 36, amountCents: 6600, dueDate: '2027-06-30',
  }, 201);
  assert.equal(all.commitments.length, 41);
  assert.equal((await request(route + '/commitments', owner.token, 'POST', first)).plan.commitments.length, 41);
  const { transactions } = await request('/transactions?month=2027-01', owner.token);
  assert.equal(transactions.length, 1);
  const transactionId = transactions[0].id;
  await request(route + '/commitments/' + transactionId, owner.token, 'PUT', { completed: true });
  await request(route + '/commitments/' + transactionId, owner.token, 'PUT', { completed: true });
  const { plans } = await request('/planning', owner.token);
  const paid = plans[0].commitments.filter(({ transaction }: PlanView['commitments'][number]) => transaction.status === 'paid');
  assert.equal(paid[0].transaction.id, transactionId);
  assert.equal(paid[0].transaction.amountCents, 14_600);
  assert.equal(plans[0].commitments.reduce((total: number, item: PlanView['commitments'][number]) =>
    total + item.transaction.amountCents, 0) - paid[0].transaction.amountCents, 296_000);
  const other = await createPlan({ ...payload, name: 'Outro imóvel' });
  await request(`/planning/${other.id}/commitments`, owner.token, 'POST', {
    kind: 'monthly', requestId: randomUUID(), transactionId,
  }, 409);
  assert.deepEqual((await request('/planning', outsider.token)).plans, []);
  await request(route, outsider.token, 'PUT', payload, 404);

  const before = createHash('sha256').update(fs.readFileSync(filename)).digest('hex');
  const reopened = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', `
    import {db} from './server/db.ts';
    const owner = db.getUserByToken(process.env.TWO_FINANCE_FIXTURE_TOKEN);
    if (!owner || db.getPlans(owner.id, null).find(plan => plan.id === process.env.TWO_FINANCE_FIXTURE_ID)?.links.length !== 41) process.exit(1);
  `], { env: { ...process.env, TWO_FINANCE_FIXTURE_TOKEN: owner.token, TWO_FINANCE_FIXTURE_ID: plan.id } });
  assert.equal(reopened.status, 0);
  assert.equal(createHash('sha256').update(fs.readFileSync(filename)).digest('hex'), before);
});

test('falha de gravação reverte o lote de compromissos e seus vínculos', async t => {
  const plan = await createPlan({ ...payload, name: 'Teste de gravação' });
  const before = fs.readFileSync(filename, 'utf8');
  const failed = t.mock.method(fs, 'renameSync', () => { throw new Error('Falha fictícia de escrita'); });
  const body = { kind: 'monthly', requestId: randomUUID(), description: 'Lote fictício', amountCents: 1000,
    count: 2, dueDate: '2032-01-10' };
  try {
    await request(`/planning/${plan.id}/commitments`, owner.token, 'POST', body, 500);
    assert.equal(fs.readFileSync(filename, 'utf8'), before);
    const { plans } = await request('/planning', owner.token);
    assert.equal(plans.find((item: PlanView) => item.id === plan.id).commitments.length, 0);
    assert.deepEqual((await request('/transactions?month=2032-01', owner.token)).transactions, []);
  } finally {
    failed.mock.restore();
  }
  assert.equal((await request(`/planning/${plan.id}/commitments`, owner.token, 'POST', body, 201)).plan.commitments.length, 2);
});

test('espaço compartilhado, divisão por participante e revogação de acesso', async () => {
  const space = db.createSpace(owner.user.id, 'Nosso espaço fictício');
  assert.equal(db.joinSpaceByInviteCodeDetailed(partner.user.id, space.inviteCode).success, true);
  const plan = await createPlan({ ...payload, name: 'Nosso imóvel' }, owner.token, true);
  const route = `/planning/${plan.id}/commitments?viewMode=shared`;
  const body = { requestId: randomUUID(), kind: 'fee', description: 'Taxa de teste', amountCents: 1001,
    splitUserPercent: 60, paidByUserId: partner.user.id, dueDate: '2027-03-01' };
  const { plan: updated } = await request(route, owner.token, 'POST', body, 201);
  assert.equal(updated.members.length, 2);
  assert.equal(updated.commitments[0].transaction.splitUserPercent, 60);
  assert.equal(updated.commitments[0].transaction.paidByUserId, partner.user.id);
  assert.equal((await request('/planning?viewMode=shared', partner.token)).plans[0].id, plan.id);
  const { transactions } = await request('/transactions?month=2027-03&viewMode=shared', partner.token);
  assert.equal(transactions.length, 1);
  assert.equal(transactions[0].id, updated.commitments[0].transaction.id);
  await request('/planning?viewMode=shared', outsider.token, 'GET', undefined, 403);
  await request(route, outsider.token, 'POST', body, 404);

  const transactionId = updated.commitments[0].transaction.id;
  await request(`/planning/${plan.id}/commitments/${transactionId}?viewMode=shared`, owner.token, 'PUT', { completed: true });
  const summaryRoute = '/summary?month=2027-03&viewMode=shared';
  const { coupleBalance: ownerBalance } = await request(summaryRoute, owner.token);
  const { coupleBalance: partnerBalance } = await request(summaryRoute, partner.token);
  assert.equal(ownerBalance.user1ShareCents, 601);
  assert.equal(ownerBalance.user2ShareCents, 400);
  assert.equal(partnerBalance.user1ShareCents, 400);
  assert.equal(partnerBalance.user2ShareCents, 601);
  assert.equal(ownerBalance.transferAmountCents, 601);
  assert.equal(partnerBalance.transferAmountCents, 601);
  assert.equal(ownerBalance.debtorUserId, owner.user.id);
  assert.equal(partnerBalance.debtorUserId, owner.user.id);
  assert.equal((await request(summaryRoute, outsider.token)).coupleBalance, null);

  await request('/spaces/unlink', owner.token, 'POST');
  await request('/planning?viewMode=shared', partner.token, 'GET', undefined, 403);
  assert.equal((await request('/planning', partner.token)).plans.length, 0);
});

test('casamento e empresa mantêm propostas e finanças em seus próprios contextos', async () => {
  const wedding = await createPlan({ ...payload, type: 'wedding', name: 'Casamento fictício' });
  const vendorId = randomUUID();
  const vendor = { name: 'Espaço fictício', status: 'reviewing', quoteCents: 120_000, category: 'Local', capacity: '100' };
  const vendorRoute = `/planning/${wedding.id}/vendors/${vendorId}`;
  const { plan: quoted } = await request(vendorRoute, owner.token, 'PUT', vendor);
  assert.equal(quoted.commitments.length, 0);
  assert.equal(quoted.vendors[0].status, 'reviewing');
  assert.equal((await request(vendorRoute, owner.token, 'PUT', { ...vendor, status: 'contracted' })).plan.vendors.length, 1);

  const company = await createPlan({ ...payload, type: 'business', name: 'Empresa fictícia' });
  const ledgerRoute = `/planning/${company.id}/business/${randomUUID()}`;
  const entry = { description: 'Venda fictícia', category: 'Venda', type: 'income', amountCents: 9999, dueDate: '2035-01-01', paymentDate: '2035-01-01' };
  const { plan: business } = await request(ledgerRoute, owner.token, 'PUT', entry);
  assert.equal(business.businessEntries[0].amountCents, 9999);
  await request(ledgerRoute, outsider.token, 'PUT', entry, 404);
  assert.deepEqual((await request('/transactions?month=2035-01', owner.token)).transactions, []);
  assert.equal((await createPlan({ ...payload, type: 'custom', name: 'Projeto livre' })).type, 'custom');
});

test('data de pagamento e rótulo de ontem respeitam o calendário local', async t => {
  const { getSaoPauloDateString } = await import('./routes/api.js');
  assert.equal(getSaoPauloDateString(new Date('2027-01-01T01:50:00Z')), '2026-12-31');
  const oldTimezone = process.env.TZ;
  process.env.TZ = 'America/Sao_Paulo';
  try {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-02T01:50:00Z') });
    assert.equal(formatFriendlyDate('2026-12-31'), 'Ontem');
  } finally {
    if (oldTimezone === undefined) delete process.env.TZ;
    else process.env.TZ = oldTimezone;
  }
});
