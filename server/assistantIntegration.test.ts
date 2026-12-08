import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { after, mock, test } from 'node:test';
import express from 'express';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), '2finance-assistant-'));
const dbFile = path.join(temp, 'database.json');
process.env.TWO_FINANCE_DB_FILE = dbFile;
const { db } = await import('./db.js');
const { apiErrorHandler, apiRouter } = await import('./routes/api.js');
const { processAssistantMessage } = await import('./assistantService.js');
const app = express();
app.use('/api', express.json(), apiRouter, apiErrorHandler);
const server = app.listen(0, '127.0.0.1');
await new Promise<void>(resolve => server.once('listening', resolve));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;

const owner = db.createUser('Conta Fictícia A', 'assistente-a@example.test', 'Senha fictícia A');
const partner = db.createUser('Conta Fictícia B', 'assistente-b@example.test', 'Senha fictícia B');
const other = db.createUser('Conta Fictícia C', 'assistente-c@example.test', 'Senha fictícia C');
const month = '2026-11';
const date = '2026-11-08';

after(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
  fs.rmSync(temp, { recursive: true, force: true });
});

function post(route: string, token: string, body: unknown) {
  return fetch(base + route, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function withModel<T>(output: unknown, work: (calls: string[]) => Promise<T>): Promise<T> {
  const realFetch = globalThis.fetch;
  const savedKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'fixture-only';
  const calls: string[] = [];
  const network = mock.method(globalThis, 'fetch', async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (url.origin === new URL(base).origin) return realFetch(input, init);
    if (url.hostname === 'api.bcb.gov.br') return Response.json([{ valor: '11.25' }]);
    assert.equal(url.hostname, 'generativelanguage.googleapis.com');
    calls.push(String(init?.body ?? ''));
    return Response.json({ candidates: [{
      content: { role: 'model', parts: [{ text: JSON.stringify(output) }] },
    }] });
  });
  try {
    return await work(calls);
  } finally {
    network.mock.restore();
    if (savedKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = savedKey;
  }
}

test('negativa ou simples reconhecimento não confirma o rascunho, e outra pessoa não herda o contexto', async () => {
  const prepare = await processAssistantMessage(owner.user, 'Gastei 45 no almoço hoje', month, date, 'me');
  assert.equal(prepare.status, 'needs_confirmation');
  const before = fs.readFileSync(dbFile, 'utf8');
  for (const message of ['não pode confirmar', 'ok']) {
    const result = await processAssistantMessage(owner.user, message, month, date, 'me');
    assert.notEqual(result.actionTaken, 'registered_transaction');
  }
  const outside = await processAssistantMessage(other.user, 'confirmar', month, date, 'me');
  assert.notEqual(outside.actionTaken, 'registered_transaction');
  assert.equal(fs.readFileSync(dbFile, 'utf8'), before);
  const approved = await processAssistantMessage(owner.user, 'confirmar', month, date, 'me');
  assert.equal(approved.actionTaken, 'registered_transaction');
  assert.equal(approved.createdTransaction.amountCents, 4500);
});

test('o rascunho permanece no espaço original e expira após desvincular', async () => {
  const space = db.createSpace(owner.user.id, 'Espaço fictício');
  assert.ok(db.joinSpaceByInviteCode(partner.user.id, space.inviteCode));
  const proposal = await processAssistantMessage(owner.user, 'Recebi 100 de salário hoje', month, date, 'shared');
  assert.equal(proposal.preparedDraft?.visibility, 'shared');
  assert.ok(db.unlinkSpace(owner.user.id));
  const before = fs.readFileSync(dbFile, 'utf8');
  const result = await processAssistantMessage(owner.user, 'confirmar', month, date, 'shared');
  assert.notEqual(result.actionTaken, 'registered_transaction');
  assert.equal(fs.readFileSync(dbFile, 'utf8'), before);
  const replacement = db.createSpace(owner.user.id, 'Outro espaço fictício');
  assert.ok(db.joinSpaceByInviteCode(partner.user.id, replacement.inviteCode));
  const afterRelink = fs.readFileSync(dbFile, 'utf8');
  const stale = await post('/assistant/confirm-draft', owner.token, { draft: proposal.preparedDraft });
  assert.equal(stale.status, 409);
  assert.equal(fs.readFileSync(dbFile, 'utf8'), afterRelink);
});

test('o modelo só propõe uma correção no escopo e a confirmação usa a alteração guardada', async () => {
  const target = db.getTransactions(owner.user.id, month, null, 'me')[0];
  const result = {
    intent: 'correction',
    replyMessage: 'Proposta',
    targetTransactionIdToCorrect: target.id,
    transactionData: { description: 'Almoço corrigido' },
  };
  await withModel(result, async calls => {
    const before = fs.readFileSync(dbFile, 'utf8');
    const forbidden = await processAssistantMessage(other.user, 'Ajuste os dados conforme solicitado', month, date, 'me');
    assert.equal(forbidden.actionTaken, 'none');
    const chat = await post('/assistant/chat', owner.token, {
      message: 'Ajuste os dados conforme solicitado',
      selectedMonth: month,
      recentHistory: [null, { sender: 'assistant', text: 'Histórico fictício' }],
      draftContext: { description: 'Exemplo sintético', privateField: 'NÃO ENVIAR' },
      requestId: 'mesmo-identificador',
    });
    assert.equal(chat.status, 200);
    const proposed = await chat.json();
    assert.equal(proposed.status, 'needs_confirmation');
    const draft = proposed.preparedDraft;
    assert.ok(draft.correctionId);
    assert.equal(fs.readFileSync(dbFile, 'utf8'), before);
    assert.ok(calls.some(call => call.includes('Histórico fictício')));
    assert.ok(calls.every(call => !call.includes('NÃO ENVIAR')));
    assert.equal((await post('/assistant/confirm-draft', other.token, { draft })).status, 404);
    const payload = { draft: { ...draft, description: 'Descrição adulterada' }, requestId: 'mesmo-identificador' };
    const approved = await post('/assistant/confirm-draft', owner.token, payload);
    assert.equal(approved.status, 200);
    assert.equal((await approved.json()).actionTaken, 'corrected_transaction');
    assert.equal(db.getTransactionById(target.id)?.description, 'Almoço corrigido');
    assert.equal((await post('/assistant/confirm-draft', owner.token, payload)).status, 200);
    assert.equal((await post('/assistant/confirm-draft', owner.token, { draft })).status, 404);
  });
});

test('proposta cancelada ou desatualizada não sobrescreve um lançamento', async () => {
  const target = db.getTransactions(owner.user.id, month, null, 'me')[0];
  await withModel({
    intent: 'correction', replyMessage: 'Proposta', targetTransactionIdToCorrect: target.id,
    transactionData: { description: 'Descrição proposta' },
  }, async () => {
    const getDraft = async () =>
      (await processAssistantMessage(owner.user, 'Ajuste a descrição solicitada', month, date, 'me')).preparedDraft!;
    const cancelled = await getDraft();
    const cancellation = await post('/assistant/cancel-draft', owner.token, { correctionId: cancelled.correctionId });
    assert.equal(cancellation.status, 200);
    assert.equal((await post('/assistant/confirm-draft', owner.token, { draft: cancelled })).status, 404);
    const outdated = await getDraft();
    assert.ok(db.updateTransaction(owner.user.id, target.id, { description: 'Alteração feita manualmente' }));
    assert.equal((await post('/assistant/confirm-draft', owner.token, { draft: outdated })).status, 409);
    assert.equal(db.getTransactionById(target.id)?.description, 'Alteração feita manualmente');
  });
});

test('rascunho do modelo não grava regras nem lançamentos sem confirmação', async () => {
  await withModel({
    intent: 'register_transaction', replyMessage: 'Ação simulada',
    transactionData: { description: 'Fornecedor fictício', type: 'expense', amountCents: 3500, dueDate: date },
  }, async () => {
    const before = fs.readFileSync(dbFile, 'utf8');
    const result = await processAssistantMessage(other.user, 'Analise a instrução financeira', month, date, 'me');
    assert.equal(result.status, 'needs_confirmation');
    assert.equal(fs.readFileSync(dbFile, 'utf8'), before);
    const confirmed = await post('/assistant/confirm-draft', other.token, { draft: result.preparedDraft });
    assert.equal(confirmed.status, 200);
    assert.equal(db.getCategoryRules(other.user.id).length, 1);
  });
});

test('extrato passa por higienização no servidor e o modelo não executa suas propostas', async () => {
  await withModel([
    { amount: 33.5, type: 'expense', date, originalDescription: 'Teste', cleanMerchant: 'Teste' },
    { amount: 20, type: 'expense', date: '2026-02-30', originalDescription: 'Data inválida' },
  ], async calls => {
    const before = fs.readFileSync(dbFile, 'utf8');
    const response = await post('/assistant/parse-statement', other.token, {
      sanitizedText: '08/11/2026 valor 33,50 email-teste@example.test',
      selectedMonth: month,
    });
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.items.length, 1);
    assert.equal(result.items[0].amountCents, 3350);
    assert.equal(calls.length, 1);
    assert.ok(calls[0].includes('[EMAIL]'));
    assert.ok(!calls[0].includes('email-teste@example.test'));
    assert.equal(fs.readFileSync(dbFile, 'utf8'), before);
  });
});

test('lote inválido ou com referência a terceiro é recusado por inteiro', async () => {
  const before = fs.readFileSync(dbFile, 'utf8');
  const item = { date, cleanMerchant: 'Comércio fictício', amountCents: 3300, type: 'expense' };
  const invalid = await post('/assistant/confirm-batch', other.token, { items: [item, { ...item, date: '2026-02-30' }] });
  assert.equal(invalid.status, 400);
  const foreign = db.getCategories(owner.user.id).find(c => c.type === 'expense')!;
  const blocked = await post('/assistant/confirm-batch', other.token, { items: [{ ...item, categoryId: foreign.id }] });
  assert.equal(blocked.status, 403);
  assert.equal(fs.readFileSync(dbFile, 'utf8'), before);
});
