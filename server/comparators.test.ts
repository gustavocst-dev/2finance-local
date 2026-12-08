import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import express from 'express';
import { comparatorCosts, weightedScore, type Comparator } from '../src/types/comparators.js';
import type { PlanningRecord } from '../src/types/planning.js';
import { comparatorFromProject } from './projectCompatibility.js';

const directory = mkdtempSync(join(tmpdir(), '2finance-comparators-'));
process.env.TWO_FINANCE_DB_FILE = join(directory, 'database.json');
process.env.TWO_FINANCE_STORAGE = 'json';
const { db, Database, emptyDatabase, prepareDatabaseImport } = await import('./db.js');
const { apiRouter, apiErrorHandler } = await import('./routes/api.js');

const app = express();
app.use(express.json());
app.use('/api', apiRouter);
app.use(apiErrorHandler);
const server = app.listen(0, '127.0.0.1');
let base: string;
before(async () => {
  if (!server.listening) await new Promise(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

after(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
  rmSync(directory, { recursive: true, force: true });
});

async function request(route: string, token: string, method = 'GET', body?: object, status = 200) {
  const response = await fetch(base + route, {
    method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  assert.equal(response.status, status, JSON.stringify(data));
  return data;
}

test('a nota ponderada ignora critérios sem nota, peso zero e notas antigas', () => {
  const criteria = [
    { id: 'a', name: 'A', weight: 3 }, { id: 'b', name: 'B', weight: 1 },
    { id: 'c', name: 'C', weight: 5 }, { id: 'd', name: 'D', weight: 0 },
  ];
  assert.equal(weightedScore(criteria, { a: 5, b: 1, d: 1, old: 1 }), 4);
  assert.equal(weightedScore(criteria, { a: 2 }), 2);
  assert.equal(weightedScore(criteria, { d: 5 }), null);
  assert.equal(weightedScore([], {}), null);
});

test('sem juros, entrada de 0% ou parcial e custo por unidade conservam os centavos', () => {
  const cash = { priceCents: 100, downPaymentPercent: 0, installments: 3, monthlyInterestPercent: 0 };
  assert.deepEqual(comparatorCosts(cash, 8), {
    downPaymentCents: 0, installmentAmounts: [34, 33, 33], installmentCents: 34, totalCents: 100, unitCents: 13,
  });
  assert.deepEqual(comparatorCosts({ ...cash, downPaymentPercent: 15 }).installmentAmounts, [29, 28, 28]);
  assert.equal(comparatorCosts({ ...cash, downPaymentPercent: 15 }).totalCents, 100);
});

test('PMT aplica juros mensais sobre a parte financiada e lida com entradas de 0% e 100%', () => {
  const terms = { priceCents: 120_000, downPaymentPercent: 0, installments: 12, monthlyInterestPercent: 1 };
  const withoutDown = comparatorCosts(terms);
  assert.equal(withoutDown.installmentCents, 10_662);
  assert.equal(withoutDown.totalCents, 127_942);
  assert.equal(comparatorCosts({ ...terms, downPaymentPercent: 25 }).totalCents, 125_957);
  assert.equal(comparatorCosts({ ...terms, monthlyInterestPercent: Number.MIN_VALUE }).totalCents, 120_000);
  for (const rate of [0, 1]) {
    assert.deepEqual(comparatorCosts({ ...terms, downPaymentPercent: 100, monthlyInterestPercent: rate }), {
      downPaymentCents: 120_000, installmentAmounts: [], installmentCents: 0, totalCents: 120_000, unitCents: null,
    });
  }
});

const project: PlanningRecord = {
  id: randomUUID(), name: 'Casamento fictício', type: 'wedding', ownerId: 'owner', spaceId: null,
  budgetCents: 500_000, downPaymentCents: 10_000, startDate: '2027-01-01', endDate: '2027-05-01',
  address: 'Centro', institution: '', terms: 'Proposta de exemplo', description: 'Descrição do projeto',
  documentUrl: 'https://example.test/documento', coverUrl: 'https://example.test/capa',
  links: [{ transactionId: 'tx-legacy', kind: 'expense' }], requests: ['create:legacy'],
  vendors: [{
    id: randomUUID(), name: 'Salão fictício', category: 'Local', status: 'contracted', quoteCents: 100_000,
    depositCents: 12_500, address: 'Centro', details: 'Com mesas', capacity: '150', terms: 'Até 10 dias',
    contact: 'ficticio@example.test', website: 'https://example.test', notes: 'Orçamento de exemplo',
  }],
  businessEntries: [{ id: 'entry1', description: 'Venda', category: 'Exemplo', type: 'income', amountCents: 2000, dueDate: '2027-01-01', paymentDate: '' }],
};

test('compatibilidade mantém projeto, fornecedores, vínculos, caixa e arquivos legados', () => {
  const original = structuredClone(project);
  const projection = comparatorFromProject(project)!;
  assert.equal(projection.id, project.id);
  assert.equal(projection.model, 'venue');
  assert.equal(projection.options[0].downPaymentPercent, 12.5);
  assert.equal(projection.options[0].status, 'chosen');
  assert.deepEqual(project, original);
  assert.equal(comparatorFromProject({ ...project, type: 'property' }), null);
  assert.equal(comparatorFromProject({ ...project, type: 'vehicle' })?.model, 'car');
  const snapshot = { ...emptyDatabase(), plans: [project] };
  const database = new Database(snapshot, () => {});
  assert.deepEqual(database.getComparators('other', null), []);
  assert.deepEqual(database.getComparators(project.ownerId, null), [projection]);
  database.saveComparator(project.ownerId, { ...projection, name: 'Comparação editada' });
  assert.deepEqual(database.getPlans(project.ownerId, null), [original]);
  const reopened = new Database(prepareDatabaseImport(database.committedData()), () => {});
  assert.equal(reopened.getComparators(project.ownerId, null)[0].name, 'Comparação editada');
});

test('API isola espaços, protege revisões e confirma contas compartilhadas uma vez', async () => {
  const owner = db.createUser('Titular', 'titular@example.test', 'senha-ficticia-da-suite', 'titular');
  const partner = db.createUser('Parceira', 'parceira@example.test', 'senha-ficticia-da-suite', 'parceira');
  const outsider = db.createUser('Terceira', 'terceira@example.test', 'senha-ficticia-da-suite', 'terceira');
  const space = db.createSpace(owner.user.id, 'Nosso espaço fictício');
  assert.equal(db.joinSpaceByInviteCodeDetailed(partner.user.id, space.inviteCode).success, true);
  const personalId = randomUUID();
  const sharedId = randomUUID();
  const optionId = randomUUID();
  const query = '?viewMode=shared';
  const details = { name: 'Compra de exemplo', model: 'blank', quantity: null, criteria: [], create: true };
  await request(`/comparators/${personalId}`, owner.token, 'PUT', details, 201);
  const { comparator: shared } = await request(`/comparators/${sharedId}` + query, owner.token, 'PUT', details, 201) as { comparator: Comparator };
  assert.equal((await request('/comparators' + query, partner.token)).comparators[0].id, sharedId);
  assert.deepEqual((await request('/comparators', partner.token)).comparators, []);
  await request('/comparators' + query, outsider.token, 'GET', undefined, 403);
  await request('/comparators/' + personalId, partner.token, 'PUT', { ...details, create: false }, 404);
  const path = `/comparators/${sharedId}/options/${optionId}`;
  const terms = { name: 'Opção de exemplo', priceCents: 1000, downPaymentPercent: 10, installments: 3, monthlyInterestPercent: 0, status: 'chosen', revision: shared.revision };
  const { comparator: withOption } = await request(path + query, partner.token, 'PUT', terms, 201);
  await request(path + query, owner.token, 'PUT', terms, 409);
  const comment = { id: randomUUID(), text: 'Comentário de exemplo' };
  const { comparator: commented } = await request(path + '/comments' + query, owner.token, 'POST', comment, 201);
  assert.equal(commented.options[0].comments.length, 1);
  assert.equal((await request(path + '/comments' + query, owner.token, 'POST', comment)).comparator.options[0].comments.length, 1);
  await request(path + '/comments' + query, outsider.token, 'POST', comment, 403);
  const decision = `/comparators/${sharedId}/decision${query}`;
  const body = { optionId, revision: commented.revision, kind: 'payables', dueDate: '2027-01-31' };
  await request(decision, owner.token, 'POST', body, 400);
  await request(decision, owner.token, 'POST', { ...body, revision: withOption.revision, confirmed: true }, 409);
  await request(decision, outsider.token, 'POST', { ...body, confirmed: true }, 403);
  const { comparator: decided } = await request(decision, owner.token, 'POST', { ...body, confirmed: true }, 201);
  const retry = await request(decision, partner.token, 'POST', { ...body, confirmed: true });
  assert.deepEqual(retry.comparator.decision, decided.decision);
  const payments = db.getTransactions(partner.user.id, undefined, space.id, 'shared').sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  assert.deepEqual(payments.map(item => [item.dueDate, item.amountCents, item.status, item.splitUserPercent]), [
    ['2027-01-31', 100, 'pending', 50], ['2027-02-28', 300, 'pending', 50], ['2027-03-31', 300, 'pending', 50], ['2027-04-30', 300, 'pending', 50],
  ]);
  assert.deepEqual(db.getTransactions(outsider.user.id), []);

  const personalPath = `/comparators/${personalId}`;
  const { comparator: personal } = await request(personalPath + '/options/' + optionId, owner.token, 'PUT', { ...terms, revision: 1 }, 201);
  const goalBody = { optionId, revision: personal.revision, kind: 'goal', confirmed: true };
  const { comparator: goal } = await request(personalPath + '/decision', owner.token, 'POST', goalBody, 201);
  assert.deepEqual((await request(personalPath + '/decision', owner.token, 'POST', goalBody)).comparator.decision, goal.decision);
  assert.equal(db.getCaixinhas(owner.user.id)[0].targetAmountCents, 1000);
  assert.deepEqual(db.getCaixinhas(partner.user.id), []);
});
