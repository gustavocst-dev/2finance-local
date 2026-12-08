import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import express from 'express';
import type { User } from '../src/types/finance.js';
import { planningDate, type PlanningRecord } from '../src/types/planning.js';
import type { ProjectView } from '../src/types/projects.js';

const directory = await mkdtemp(join(tmpdir(), '2finance-projects-'));
const filename = join(directory, 'database.json');
const databaseUrl = process.env.TWO_FINANCE_PROJECTS_TEST_DATABASE_URL;
process.env.TWO_FINANCE_DB_FILE = filename;
process.env.TWO_FINANCE_STORAGE = databaseUrl ? 'postgres' : 'json';
if (databaseUrl) {
  const url = new URL(databaseUrl);
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
  assert.equal(url.pathname, '/twofinance_projects_test');
  process.env.TWO_FINANCE_LOCAL_POSTGRES = '1';
}
const { emptyDatabase, getSaoPauloDateString } = await import('./db.js');
const { createPostgresPool, postgresRequests } = await import('./postgres.js');
const { apiRouter, apiErrorHandler } = await import('./routes/api.js');
const today = getSaoPauloDateString();

type Account = { token: string; user: User };
const shared = '?viewMode=shared';
const projectRoute = (id = '') => '/projects' + (id ? '/' + id : '');
const description = '100 convidados, quinta-feira, sem bar.';

test('Projetos integra permissões, persistência, caixinhas, contrato do casamento, pagamentos e assistente', async t => {
  const pool = databaseUrl ? createPostgresPool(databaseUrl) : undefined;
  const runtime = databaseUrl ? createPostgresPool(databaseUrl) : undefined;
  const app = express();
  app.use(express.json());
  if (pool && runtime) {
    const migration = await readFile(new URL('../supabase/migrations/202612020001_private_storage.sql', import.meta.url), 'utf8');
    const access = await readFile(new URL('../supabase/runtime-access.sql', import.meta.url), 'utf8');
    await pool.query(migration);
    await pool.query("DO $$ BEGIN CREATE ROLE twofinance_app NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$");
    await pool.query(access);
    await pool.query('INSERT INTO twofinance_private.app_state(payload) VALUES($1::jsonb)', [emptyDatabase()]);
    runtime.on('connect', client => void client.query('SET ROLE twofinance_app'));
    app.use('/api', postgresRequests(runtime));
  }
  app.use('/api', apiRouter, apiErrorHandler);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await Promise.all([pool?.end(), runtime?.end()]);
    await rm(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  async function request(route: string, token?: string, method = 'GET', body?: object, status = 200) {
    const response = await fetch(base + route, {
      method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status, status, `${method} ${route} · ${JSON.stringify(data)}`);
    return data;
  }
  function register(name: string): Promise<Account> {
    return request('/auth/register', undefined, 'POST', { name, email: name + '@example.test', password: 'Fictícia para a suíte.' }, 201);
  }

  const host = await register('Titular');
  const partner = await register('Parceira');
  const stranger = await register('Terceira');
  const { space } = await request('/spaces/create', host.token, 'POST', {}, 201);
  await request('/spaces/join', partner.token, 'POST', { inviteCode: space.inviteCode });
  const other = await register('Quarta');
  const { space: otherSpace } = await request('/spaces/create', stranger.token, 'POST', {}, 201);
  await request('/spaces/join', other.token, 'POST', { inviteCode: otherSpace.inviteCode });
  await request('/projects', undefined, 'GET', undefined, 401);
  const defaults = {
    name: 'Nosso Casamento', type: 'wedding', description, budgetCents: 3_599_000,
    startDate: '2026-11-01', endDate: '2028-09-30', status: 'active', icon: 'wedding',
    responsibleIds: [host.user.id, partner.user.id], firstShareCents: 2_000_001,
  };
  const createRoute = projectRoute(randomUUID()) + shared;
  const { project: created }: { project: ProjectView } = await request(createRoute, host.token, 'PUT', { ...defaults, create: true }, 201);
  const pj = projectRoute(created.id);
  const { project: retry } = await request(createRoute, host.token, 'PUT', { ...defaults, create: true });
  assert.equal(retry.id, created.id);
  assert.deepEqual((await request(pj + shared, partner.token)).project.contributions.map((item: ProjectView['contributions'][number]) => item.shareCents), [2_000_001, 1_598_999]);
  await request(pj, host.token, 'GET', undefined, 404);
  await request(pj + shared, stranger.token, 'GET', undefined, 404);
  await request(pj + shared, stranger.token, 'PUT', defaults, 404);
  await request(pj + shared, stranger.token, 'DELETE', { revision: 0 }, 404);
  assert.deepEqual((await request('/projects' + shared, stranger.token)).projects, []);
  await request(pj + shared, partner.token, 'DELETE', { revision: 0 }, 403);
  assert.deepEqual((await request('/comparators' + shared, host.token)).comparators, []);
  const { project: privateProject } = await request(projectRoute(randomUUID()), host.token, 'PUT', {
    ...defaults, create: true, name: 'Viagem privada', type: 'trip', firstShareCents: null, responsibleIds: [host.user.id],
  }, 201);
  await request(projectRoute(privateProject.id), partner.token, 'GET', undefined, 404);
  await request(projectRoute(privateProject.id) + shared, partner.token, 'GET', undefined, 404);
  await request(projectRoute(privateProject.id), stranger.token, 'DELETE', { revision: 0 }, 404);

  const savings = async (name: string, visibility: string, currentBalanceCents: number) =>
    (await request('/caixinhas', host.token, 'POST', { name, visibility, currentBalanceCents }, 201)).caixinha.id;
  const privateSavings = await savings('Reserva privada', 'personal', 700);
  const sharedSavings = await savings('Sinal do salão', 'shared', 50000);
  const otherSavings = await savings('Fundo do casal', 'shared', 15000);
  await request(pj + '/savings' + shared, host.token, 'PUT', { revision: 0, savingsIds: [privateSavings] }, 404);
  const { project: withSavings } = await request(pj + '/savings' + shared, host.token, 'PUT',
    { revision: 0, savingsIds: [sharedSavings, otherSavings], savingsGoalCents: 359900 });
  assert.equal(withSavings.summary.savedCents, 65000);
  assert.equal(withSavings.summary.savingsGapCents, 294900);
  await request('/caixinhas/' + sharedSavings + '/action', partner.token, 'POST', { action: 'deposit', amountCents: 1050 });
  const { project: afterDeposit } = await request(pj + shared, partner.token);
  assert.equal(afterDeposit.summary.savedCents, 66050);
  assert.equal(afterDeposit.savingsHistory.at(-1).amountCents, 66050);
  assert.equal(afterDeposit.summary.paidCents, 0);
  const { project: otherProject } = await request(projectRoute(randomUUID()) + shared, host.token, 'PUT', { ...defaults, name: 'Festa reserva', firstShareCents: null, create: true }, 201);
  assert.deepEqual((otherProject as ProjectView).contributions.map(item => item.shareCents), [1799500, 1799500]);
  await request(projectRoute(otherProject.id) + '/savings' + shared, host.token, 'PUT', {
    revision: otherProject.revision, savingsIds: [sharedSavings],
  }, 409);

  const expense = pj + '/expenses/' + randomUUID();
  const contract = { description: 'Salão', amountCents: 3599000, contractedDate: '', categoryId: '', vendor: 'Fornecedor fictício', method: 'pix', frequency: 'custom' };
  let { project }: { project: ProjectView } = await request(expense + shared, partner.token, 'PUT', { ...contract, revision: withSavings.revision, create: true }, 201);
  assert.equal(project.summary.contractedCents, 0);
  assert.equal(project.summary.pendingCents, 0);
  assert.equal(project.summary.paidCents, 0);
  await request(expense + '/installments' + shared, partner.token, 'POST', {
    revision: project.revision, installments: [{ amountCents: 12500, dueDate: '2026-12-20' }],
  }, 400);
  ({ project } = await request(expense + shared, partner.token, 'PUT', { ...contract, contractedDate: today, revision: project.revision }));
  assert.equal(project.summary.contractedCents, 3599000);
  assert.equal(project.summary.undatedCents, 3599000);

  const termIds = [randomUUID(), randomUUID(), randomUUID()];
  const batches = [
    { name: 'Sinal', amountCents: 50000, count: 4 },
    { name: 'Restante da entrada', amountCents: 309900, count: 4 },
    { name: 'Saldo', amountCents: 3239100, count: 17, firstMonth: '2027-04', lastMonth: '2028-08' },
  ];
  for (const [index, batch] of batches.entries()) {
    ({ project } = await request(expense + '/terms/' + termIds[index] + shared, host.token, 'PUT', { ...batch, revision: project.revision, create: true }));
  }
  assert.equal(project.expenses[0].installmentPlans.length, 3);
  assert.equal(project.expenses[0].transactions.length, 0);
  assert.equal(project.summary.pendingCents, 3599000);
  await request(expense + '/installments' + shared, host.token, 'POST', {
    revision: project.revision, installments: [{ amountCents: 10, dueDate: '2026-12-20' }],
  }, 400);

  const validDates = (initial: string, amount: number, count: number) =>
    Array.from({ length: count }, (_, i) => ({
      dueDate: planningDate(initial, i), amountCents: Math.floor(amount / count) + (i < amount % count ? 1 : 0),
    }));
  for (const [index, batch] of batches.entries()) {
    const installments = validDates(['2026-12-08', '2027-01-15', '2027-04-30'][index], batch.amountCents, batch.count);
    const body = { revision: project.revision, termId: termIds[index], installments };
    const [first, second] = await Promise.all([1, 2].map(async () => {
      const response = await fetch(base + expense + '/installments' + shared, {
        method: 'POST', headers: { Authorization: 'Bearer ' + host.token, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return [response.status, await response.json()] as const;
    }));
    const responses = [first, second];
    // JSON processes mutations synchronously. PostgreSQL serializes independent requests.
    assert.deepEqual(responses.map(item => item[0]).sort(), [201, 409]);
    project = responses.find(item => item[0] === 201)![1].project;
  }
  assert.equal(project.summary.undatedCents, 0);
  assert.equal(project.summary.paidCents, 0);
  assert.equal(project.expenses[0].transactions.length, 25);
  assert.equal(project.expenses[0].transactions.reduce((sum, tx) => sum + tx.amountCents, 0), 3599000);
  assert.equal(project.expenses[0].transactions.at(-1)?.dueDate, '2028-08-30');
  const last = project.expenses[0].transactions.at(-1)!;
  await request(expense + '/installments/' + last.id + shared, host.token, 'DELETE', {
    revision: project.revision, expectedDueDate: last.dueDate, expectedAmountCents: last.amountCents + 1,
  }, 409);
  ({ project } = await request(expense + '/installments/' + last.id + shared, host.token, 'DELETE', {
    revision: project.revision, expectedDueDate: last.dueDate, expectedAmountCents: last.amountCents,
  }));
  assert.equal(project.summary.undatedCents, last.amountCents);
  assert.equal(project.expenses[0].transactions.length, 24);
  ({ project } = await request(expense + '/installments' + shared, host.token, 'POST', {
    revision: project.revision, installments: [{ amountCents: last.amountCents, dueDate: last.dueDate }],
  }, 201));
  assert.equal(project.expenses[0].transactions.length, 25);
  assert.ok(!project.expenses[0].transactions.some(item => item.id === last.id));


  const tx = project.expenses[0].transactions[0];
  const slices = expense + '/installments/' + tx.id + shared;
  ({ project } = await request(slices, host.token, 'PUT', {
    revision: project.revision, amountCents: 12500, dueDate: '2027-01-02',
    expectedAmountCents: 12500, expectedDueDate: tx.dueDate,
  }));
  const partial = { revision: project.revision, requestId: randomUUID(), amountCents: 5000, expectedAmountCents: 12500,
    transactionIds: [tx.id], paidByUserId: partner.user.id, paymentDate: today };
  ({ project } = await request(pj + '/payments' + shared, partner.token, 'POST', partial));
  assert.equal((await request(pj + '/payments' + shared, partner.token, 'POST', partial)).project.summary.paidCents, 5000);
  assert.equal(project.expenses[0].transactions.find(item => item.id === tx.id)?.amountCents, 7500);
  assert.equal(project.expenses[0].transactions.find(item => item.id === tx.id)?.dueDate, '2027-01-02');
  const allocated = project.expenses[0].transactions.filter(item => item.id === tx.id || item.paymentDate === today);
  const authorShare = allocated.reduce((sum, item) => sum + Math.round(item.amountCents * (item.splitUserPercent ?? 50) / 100), 0);
  assert.equal(authorShare, Math.round(tx.amountCents * (tx.splitUserPercent ?? 50) / 100));
  assert.equal(project.summary.pendingCents, 3594000);
  assert.equal(project.contributions.find(member => member.id === partner.user.id)?.paidCents, 5000);

  await request('/transactions/' + tx.id + '/toggle-paid', host.token, 'PUT', {});
  ({ project } = await request(pj + shared, host.token));
  assert.equal(project.summary.paidCents, 12500);
  const ids = project.expenses[0].transactions.filter(item => item.status === 'pending').map(item => item.id);
  ({ project } = await request(pj + '/payments' + shared, host.token, 'POST', { revision: project.revision,
    requestId: randomUUID(), transactionIds: ids, expectedAmountCents: 3586500, paymentDate: today, paidByUserId: host.user.id }));
  assert.equal(project.summary.paidCents, 3599000);
  assert.equal(project.summary.pendingCents, 0);
  assert.equal(project.summary.savedCents, 66050);
  assert.equal(project.contributions[1].paidCents, 5000);
  const answer = await request('/assistant/chat', partner.token, 'POST', { message: 'Quanto já pagamos no nosso casamento?', viewMode: 'shared' });
  assert.match(answer.message, /35\.990,00/);
  const privateAnswer = await request('/assistant/chat', partner.token, 'POST', { message: 'Quanto falta pagar?', projectId: privateProject.id });
  assert.equal(privateAnswer.status, 'clarification');
  assert.ok(!privateAnswer.message.includes(privateProject.name));

  const backup = 'Salão antigo';
  const { plan: old } = await request('/planning/' + randomUUID() + shared, host.token, 'PUT', {
    create: true, name: backup, type: 'wedding', budgetCents: 9950,
  }, 201);
  assert.equal((await request(projectRoute(old.id) + shared, partner.token)).project.legacy, true);
  assert.ok((await request('/comparators' + shared, partner.token)).comparators.some((item: { id: string }) => item.id === old.id));
  const oldRoute = projectRoute(old.id);
  const { plan: oldWithTx } = await request('/planning/' + old.id + '/commitments' + shared, host.token, 'POST', {
    requestId: randomUUID(), kind: 'vendor', description: 'Histórico', amountCents: 9950, dueDate: today,
  }, 201);
  const oldTx = oldWithTx.commitments[0].transaction;
  const { project: oldPaid } = await request(oldRoute + '/payments' + shared, partner.token, 'POST', {
    revision: 0, requestId: randomUUID(), transactionIds: [oldTx.id], expectedAmountCents: 9950,
    paymentDate: today, paidByUserId: partner.user.id, amountCents: 4000,
  });
  assert.equal(oldPaid.summary.contractedCents, 9950);
  assert.equal(oldPaid.summary.pendingCents, 5950);
  assert.equal(oldPaid.summary.paidCents, 4000);


  const linkExpense = pj + '/expenses/' + randomUUID();
  const txRoute = '/transactions?viewMode=shared';
  const { transaction: existing } = await request('/transactions', host.token, 'POST', {
    description: 'Item existente', amountCents: 275, type: 'expense', dueDate: today, status: 'paid', visibility: 'shared',
  }, 201);
  const beforeLink = (await request(txRoute, host.token)).transactions.length;
  ({ project } = await request(linkExpense + shared, host.token, 'PUT', { ...contract, contractedDate: today, amountCents: 550, revision: project.revision, create: true }, 201));
  ({ project } = await request(linkExpense + '/installments' + shared, host.token, 'POST', {
    revision: project.revision, transactionIds: [existing.id],
  }, 201));
  assert.equal((await request(txRoute, host.token)).transactions.length, beforeLink);
  assert.equal(project.summary.paidCents, 3599275);
  await request(linkExpense + '/installments' + shared, host.token, 'POST', {
    revision: project.revision, transactionIds: [existing.id],
  }, 409);

  ({ project } = await request(pj + shared, host.token, 'PUT', { ...defaults, name: 'Casamento concluído', status: 'completed', revision: project.revision }));
  assert.equal(project.status, 'completed');
  const persisted = pool ? (await pool.query('SELECT payload FROM twofinance_private.app_state')).rows[0].payload
    : JSON.parse(await readFile(filename, 'utf8'));
  assert.ok(persisted.plans.some((plan: PlanningRecord) => plan.name === project.name && plan.project?.status === 'completed'));
  await request(pj + shared, host.token, 'DELETE', { revision: project.revision });
  await request(pj + shared, partner.token, 'GET', undefined, 404);
  assert.equal((await request(txRoute, host.token)).transactions.length, beforeLink);
  await request(projectRoute(otherProject.id) + '/savings' + shared, host.token, 'PUT', {
    revision: otherProject.revision, savingsIds: [sharedSavings],
  });
});
