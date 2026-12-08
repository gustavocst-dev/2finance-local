/**
 * Testes de Segurança contra Mass Assignment (FASE 1.2)
 * Cobre transações pessoais/compartilhadas, contas financeiras e caixinhas.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { db } from './db.js';
import { apiRouter } from './routes/api.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_FILE = path.resolve(__dirname, '../data/database.json');

interface AuthResult {
  token: string;
  user: {
    id: string;
    name: string;
    username: string;
    email: string;
  };
}

async function httpReq(
  baseUrl: string,
  route: string,
  options: { method?: string; token?: string; rawBody?: string; body?: unknown } = {}
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  const res = await fetch(`${baseUrl}${route}`, {
    method: options.method || 'GET',
    headers,
    body:
      options.rawBody !== undefined
        ? options.rawBody
        : options.body !== undefined
        ? JSON.stringify(options.body)
        : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, body: json };
}

async function registerUser(baseUrl: string, suffix: string): Promise<AuthResult> {
  const email = `mass_assign_${suffix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}@test.com`;
  const username = `ma_${suffix}_${Math.random().toString(36).slice(2, 7)}`;
  const res = await httpReq(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: {
      name: `User ${suffix}`,
      email,
      username,
      password: 'PasswordForte123!',
    },
  });
  assert.strictEqual(res.status, 201, `Cadastro de ${suffix} deve retornar 201`);
  return res.body as AuthResult;
}

async function runMassAssignmentTests() {
  console.log('=== INICIANDO TESTES DE CORREÇÃO DE MASS ASSIGNMENT (FASE 1.2) ===\n');

  const hadDbFile = fs.existsSync(DB_FILE);
  const originalDbBytes = hadDbFile ? fs.readFileSync(DB_FILE) : null;

  const app = express();
  app.use(express.json());
  app.use('/api', apiRouter);

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  let passed = 0;
  let total = 0;

  async function runCase(name: string, fn: () => Promise<void> | void) {
    total++;
    try {
      await fn();
      passed++;
      console.log(`✅ [PASS] ${name}`);
    } catch (err) {
      console.error(`❌ [FAIL] ${name}:`, err);
      process.exitCode = 1;
    }
  }

  try {
    // Cria casal A + B e terceiro C (com seu próprio espaço para testar troca de spaceId)
    const userA = await registerUser(baseUrl, 'A');
    const userB = await registerUser(baseUrl, 'B');
    const userC = await registerUser(baseUrl, 'C');
    const userD = await registerUser(baseUrl, 'D');

    const spaceABRes = await httpReq(baseUrl, '/api/spaces/create', {
      method: 'POST',
      token: userA.token,
      body: { name: 'Espaço A+B' },
    });
    assert.strictEqual(spaceABRes.status, 201);
    const spaceABId = spaceABRes.body.space.id as string;

    const joinBRes = await httpReq(baseUrl, '/api/spaces/join', {
      method: 'POST',
      token: userB.token,
      body: { inviteCode: spaceABRes.body.space.inviteCode },
    });
    assert.strictEqual(joinBRes.status, 200);

    const spaceCDRes = await httpReq(baseUrl, '/api/spaces/create', {
      method: 'POST',
      token: userC.token,
      body: { name: 'Espaço C+D' },
    });
    const spaceCDId = spaceCDRes.body.space.id as string;
    await httpReq(baseUrl, '/api/spaces/join', {
      method: 'POST',
      token: userD.token,
      body: { inviteCode: spaceCDRes.body.space.inviteCode },
    });

    const accA = db.getAccounts(userA.user.id)[0];
    const accB = db.getAccounts(userB.user.id)[0];
    const accC = db.getAccounts(userC.user.id)[0];
    const catExpA = db.getCategories(userA.user.id).find((c) => c.type === 'expense')!;
    const catExpB = db.getCategories(userB.user.id).find((c) => c.type === 'expense')!;
    const catExpC = db.getCategories(userC.user.id).find((c) => c.type === 'expense')!;

    // Cria registros iniciais via HTTP
    const personalTxCreate = await httpReq(baseUrl, '/api/transactions', {
      method: 'POST',
      token: userA.token,
      body: {
        description: 'Café Pessoal',
        amountCents: 1500,
        type: 'expense',
        categoryId: catExpA.id,
        accountId: accA.id,
        dueDate: '2026-11-10',
        paymentDate: '2026-11-10',
        status: 'paid',
        visibility: 'personal',
      },
    });
    assert.strictEqual(personalTxCreate.status, 201);
    const personalTxId = personalTxCreate.body.transaction.id as string;

    const sharedTxCreate = await httpReq(baseUrl, '/api/transactions', {
      method: 'POST',
      token: userA.token,
      body: {
        description: 'Aluguel Casal',
        amountCents: 200000,
        type: 'expense',
        categoryId: catExpA.id,
        accountId: accA.id,
        dueDate: '2026-11-05',
        paymentDate: '2026-11-05',
        status: 'paid',
        visibility: 'shared',
        paidByUserId: userA.user.id,
      },
    });
    assert.strictEqual(sharedTxCreate.status, 201);
    const sharedTxId = sharedTxCreate.body.transaction.id as string;

    const cxPersonalCreate = await httpReq(baseUrl, '/api/caixinhas', {
      method: 'POST',
      token: userA.token,
      body: {
        name: 'Reserva A',
        institution: 'Nubank',
        currentBalanceCents: 100000,
        targetAmountCents: 500000,
        yieldRule: 'cdi',
        cdiPercentage: 100,
        visibility: 'personal',
      },
    });
    assert.strictEqual(cxPersonalCreate.status, 201);
    const cxPersonalId = cxPersonalCreate.body.caixinha.id as string;

    const cxSharedCreate = await httpReq(baseUrl, '/api/caixinhas', {
      method: 'POST',
      token: userA.token,
      body: {
        name: 'Viagem A+B',
        institution: 'Inter',
        currentBalanceCents: 300000,
        targetAmountCents: 1000000,
        yieldRule: 'cdi',
        cdiPercentage: 105,
        visibility: 'shared',
      },
    });
    assert.strictEqual(cxSharedCreate.status, 201);
    const cxSharedId = cxSharedCreate.body.caixinha.id as string;

    // 1. Atualização legítima de uma transação pessoal
    await runCase('1. Atualização legítima de transação pessoal (incluindo payload padrão do TransactionModal)', async () => {
      const res = await httpReq(baseUrl, `/api/transactions/${personalTxId}`, {
        method: 'PUT',
        token: userA.token,
        body: {
          id: personalTxId, // TransactionModal envia o mesmo id
          description: 'Café Especial Atualizado',
          amountCents: 2250,
          type: 'expense',
          categoryId: catExpA.id,
          accountId: accA.id,
          targetAccountId: null,
          dueDate: '2026-11-11',
          paymentDate: '2026-11-11',
          status: 'paid',
          visibility: 'personal', // TransactionModal envia a mesma visibilidade
          paidByUserId: userA.user.id,
          notes: 'Padaria do bairro',
          applyToFutureRecurrences: false,
        },
      });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.body.transaction.description, 'Café Especial Atualizado');
      assert.strictEqual(res.body.transaction.amountCents, 2250);
      assert.strictEqual(res.body.transaction.notes, 'Padaria do bairro');
      assert.strictEqual(res.body.transaction.userId, userA.user.id);

      const toggleRes = await httpReq(baseUrl, `/api/transactions/${personalTxId}/toggle-paid`, {
        method: 'PUT',
        token: userA.token,
      });
      assert.strictEqual(toggleRes.status, 200);
      assert.strictEqual(toggleRes.body.transaction.status, 'pending');
    });

    // 2. Atualização legítima de uma transação compartilhada (por criador A e parceiro B)
    await runCase('2. Atualização legítima de transação compartilhada pelo criador e pelo parceiro', async () => {
      const resByB = await httpReq(baseUrl, `/api/transactions/${sharedTxId}`, {
        method: 'PUT',
        token: userB.token,
        body: {
          id: sharedTxId,
          description: 'Aluguel + Condomínio Casal',
          amountCents: 245000,
          type: 'expense',
          categoryId: catExpA.id, // mantido o original do criador
          accountId: accA.id, // mantido o original do criador
          targetAccountId: null,
          dueDate: '2026-11-05',
          paymentDate: '2026-11-05',
          status: 'paid',
          visibility: 'shared',
          paidByUserId: userB.user.id, // alterado para o parceiro B do mesmo espaço
          splitType: 'custom',
          splitUserPercent: 60,
          applyToFutureRecurrences: false,
        },
      });
      assert.strictEqual(resByB.status, 200);
      assert.strictEqual(resByB.body.transaction.description, 'Aluguel + Condomínio Casal');
      assert.strictEqual(resByB.body.transaction.amountCents, 245000);
      assert.strictEqual(resByB.body.transaction.paidByUserId, userB.user.id);
      assert.strictEqual(resByB.body.transaction.userId, userA.user.id);
      assert.strictEqual(resByB.body.transaction.spaceId, spaceABId);

      // Parceiro B também pode usar a própria conta/categoria ao editar
      const resByBWithOwnRefs = await httpReq(baseUrl, `/api/transactions/${sharedTxId}`, {
        method: 'PUT',
        token: userB.token,
        body: {
          accountId: accB.id,
          categoryId: catExpB.id,
        },
      });
      assert.strictEqual(resByBWithOwnRefs.status, 200);
      assert.strictEqual(resByBWithOwnRefs.body.transaction.accountId, accB.id);
    });

    // 3. Atualização legítima de uma conta
    await runCase('3. Atualização legítima de conta financeira', async () => {
      const res = await httpReq(baseUrl, `/api/accounts/${accA.id}`, {
        method: 'PUT',
        token: userA.token,
        body: {
          name: 'Nubank Principal Editada',
          institution: 'Nu Pagamentos',
          type: 'checking',
          initialBalanceCents: 150000,
          color: '#10B981',
          isDefault: true,
        },
      });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.body.account.name, 'Nubank Principal Editada');
      assert.strictEqual(res.body.account.initialBalanceCents, 150000);
      assert.strictEqual(res.body.account.userId, userA.user.id);
    });

    // 4. Atualização legítima de uma caixinha (pessoal e compartilhada)
    await runCase('4. Atualização legítima de caixinha pessoal e compartilhada + /action', async () => {
      const resPersonal = await httpReq(baseUrl, `/api/caixinhas/${cxPersonalId}`, {
        method: 'PUT',
        token: userA.token,
        body: {
          name: 'Reserva Emergência A',
          institution: 'Nubank Caixinhas',
          currentBalanceCents: 120000,
          targetAmountCents: 600000,
          yieldRule: 'cdi',
          cdiPercentage: 102,
          visibility: 'personal',
          notes: 'Liquidez diária',
        },
      });
      assert.strictEqual(resPersonal.status, 200);
      assert.strictEqual(resPersonal.body.caixinha.name, 'Reserva Emergência A');
      assert.strictEqual(resPersonal.body.caixinha.currentBalanceCents, 120000);

      const resSharedByB = await httpReq(baseUrl, `/api/caixinhas/${cxSharedId}`, {
        method: 'PUT',
        token: userB.token,
        body: {
          name: 'Viagem Europa A+B',
          cdiPercentage: 110,
          visibility: 'shared',
        },
      });
      assert.strictEqual(resSharedByB.status, 200);
      assert.strictEqual(resSharedByB.body.caixinha.name, 'Viagem Europa A+B');
      assert.strictEqual(resSharedByB.body.caixinha.userId, userA.user.id);

      const actionRes = await httpReq(baseUrl, `/api/caixinhas/${cxSharedId}/action`, {
        method: 'POST',
        token: userB.token,
        body: { action: 'deposit', amountCents: 50000, accountId: accB.id },
      });
      assert.strictEqual(actionRes.status, 200);
      assert.strictEqual(actionRes.body.newBalanceCents, 350000);
    });

    // 5. Tentativa de alterar userId
    await runCase('5. Bloqueio de tentativa de alterar userId em transação, conta e caixinha', async () => {
      const txAttempt = await httpReq(baseUrl, `/api/transactions/${personalTxId}`, {
        method: 'PUT',
        token: userA.token,
        body: { description: 'Tentativa userId', userId: userC.user.id },
      });
      assert.strictEqual(txAttempt.status, 400);

      const sharedTxPartnerAttempt = await httpReq(baseUrl, `/api/transactions/${sharedTxId}`, {
        method: 'PUT',
        token: userB.token,
        body: { userId: userB.user.id },
      });
      assert.strictEqual(sharedTxPartnerAttempt.status, 400);

      const accAttempt = await httpReq(baseUrl, `/api/accounts/${accA.id}`, {
        method: 'PUT',
        token: userA.token,
        body: { name: 'Conta Roubada', userId: userC.user.id },
      });
      assert.strictEqual(accAttempt.status, 400);

      const cxAttempt = await httpReq(baseUrl, `/api/caixinhas/${cxSharedId}`, {
        method: 'PUT',
        token: userB.token,
        body: { name: 'Caixinha Roubada', userId: userB.user.id },
      });
      assert.strictEqual(cxAttempt.status, 400);

      assert.strictEqual(db.getTransactionById(personalTxId)!.userId, userA.user.id);
      assert.strictEqual(db.getTransactionById(sharedTxId)!.userId, userA.user.id);
      assert.strictEqual(db.getAccountById(accA.id)!.userId, userA.user.id);
      assert.strictEqual(db.getCaixinhaById(cxSharedId)!.userId, userA.user.id);
    });

    // 6. Tentativa de alterar spaceId
    await runCase('6. Bloqueio de tentativa de alterar spaceId em transação e caixinha', async () => {
      const txAttempt = await httpReq(baseUrl, `/api/transactions/${sharedTxId}`, {
        method: 'PUT',
        token: userA.token,
        body: { description: 'Injeção em outro espaço', spaceId: spaceCDId },
      });
      assert.strictEqual(txAttempt.status, 400);

      const personalTxSpaceAttempt = await httpReq(baseUrl, `/api/transactions/${personalTxId}`, {
        method: 'PUT',
        token: userA.token,
        body: { spaceId: spaceCDId },
      });
      assert.strictEqual(personalTxSpaceAttempt.status, 400);

      const cxAttempt = await httpReq(baseUrl, `/api/caixinhas/${cxSharedId}`, {
        method: 'PUT',
        token: userA.token,
        body: { spaceId: spaceCDId },
      });
      assert.strictEqual(cxAttempt.status, 400);

      assert.strictEqual(db.getTransactionById(sharedTxId)!.spaceId, spaceABId);
      assert.strictEqual(db.getTransactionById(personalTxId)!.spaceId, null);
      assert.strictEqual(db.getCaixinhaById(cxSharedId)!.spaceId, spaceABId);
    });

    // 7. Tentativa de alterar visibility
    await runCase('7. Bloqueio de tentativa de alterar visibility em transação e caixinha', async () => {
      const txPersonalToShared = await httpReq(baseUrl, `/api/transactions/${personalTxId}`, {
        method: 'PUT',
        token: userA.token,
        body: { visibility: 'shared' },
      });
      assert.strictEqual(txPersonalToShared.status, 400);

      const txSharedToPersonal = await httpReq(baseUrl, `/api/transactions/${sharedTxId}`, {
        method: 'PUT',
        token: userB.token,
        body: { visibility: 'personal' },
      });
      assert.strictEqual(txSharedToPersonal.status, 400);

      const cxPersonalToShared = await httpReq(baseUrl, `/api/caixinhas/${cxPersonalId}`, {
        method: 'PUT',
        token: userA.token,
        body: { visibility: 'shared' },
      });
      assert.strictEqual(cxPersonalToShared.status, 400);

      const cxSharedToPersonal = await httpReq(baseUrl, `/api/caixinhas/${cxSharedId}`, {
        method: 'PUT',
        token: userB.token,
        body: { visibility: 'personal' },
      });
      assert.strictEqual(cxSharedToPersonal.status, 400);

      assert.strictEqual(db.getTransactionById(personalTxId)!.visibility, 'personal');
      assert.strictEqual(db.getTransactionById(sharedTxId)!.visibility, 'shared');
      assert.strictEqual(db.getCaixinhaById(cxPersonalId)!.visibility, 'personal');
      assert.strictEqual(db.getCaixinhaById(cxSharedId)!.visibility, 'shared');
    });

    // 8. Tentativa de modificar IDs e campos internos
    await runCase('8. Bloqueio de modificação de IDs e campos internos (createdAt, recorrência, lastUpdateDate)', async () => {
      const instRes = await httpReq(baseUrl, '/api/transactions/installments', {
        method: 'POST',
        token: userA.token,
        body: {
          description: 'Notebook',
          amountCents: 100000,
          totalAmountCents: 300000,
          type: 'expense',
          categoryId: catExpA.id,
          accountId: accA.id,
          dueDate: '2026-11-15',
          status: 'paid',
          visibility: 'personal',
          totalInstallments: 3,
        },
      });
      assert.strictEqual(instRes.status, 201);
      const firstInst = instRes.body.transactions[0];

      const origCreatedAt = firstInst.createdAt;
      const origParentId = firstInst.parentRecurrenceId;

      for (const payload of [
        { id: 'tx_id_forjado' },
        { createdAt: '2000-01-01T00:00:00.000Z' },
        { installmentNumber: 99 },
        { totalInstallments: 1 },
        { parentRecurrenceId: 'rec_forjado' },
        { isRecurring: false },
      ]) {
        const res = await httpReq(baseUrl, `/api/transactions/${firstInst.id}`, {
          method: 'PUT',
          token: userA.token,
          body: payload,
        });
        assert.strictEqual(res.status, 400, `Deve rejeitar ${Object.keys(payload)[0]}`);
      }

      const accIdAttempt = await httpReq(baseUrl, `/api/accounts/${accA.id}`, {
        method: 'PUT',
        token: userA.token,
        body: { id: 'acc_forjada' },
      });
      assert.strictEqual(accIdAttempt.status, 400);

      const accCreatedAtAttempt = await httpReq(baseUrl, `/api/accounts/${accA.id}`, {
        method: 'PUT',
        token: userA.token,
        body: { createdAt: '2000-01-01T00:00:00.000Z' },
      });
      assert.strictEqual(accCreatedAtAttempt.status, 400);

      const cxLastUpdateAttempt = await httpReq(baseUrl, `/api/caixinhas/${cxPersonalId}`, {
        method: 'PUT',
        token: userA.token,
        body: { lastUpdateDate: '1999-01-01' },
      });
      assert.strictEqual(cxLastUpdateAttempt.status, 400);

      const cxIdAttempt = await httpReq(baseUrl, `/api/caixinhas/${cxPersonalId}`, {
        method: 'PUT',
        token: userA.token,
        body: { id: 'cx_forjada' },
      });
      assert.strictEqual(cxIdAttempt.status, 400);

      const storedInst = db.getTransactionById(firstInst.id)!;
      assert.strictEqual(storedInst.createdAt, origCreatedAt);
      assert.strictEqual(storedInst.installmentNumber, 1);
      assert.strictEqual(storedInst.totalInstallments, 3);
      assert.strictEqual(storedInst.parentRecurrenceId, origParentId);
    });

    // 9. Tentativa de alterar campos não permitidos por meio de propriedades adicionais
    await runCase('9. Bloqueio de propriedades adicionais arbitrárias e tentativa de poluição de protótipo', async () => {
      const txExtra = await httpReq(baseUrl, `/api/transactions/${personalTxId}`, {
        method: 'PUT',
        token: userA.token,
        body: { description: 'Normal', isAdmin: true, internalFlag: 'hack' },
      });
      assert.strictEqual(txExtra.status, 400);

      const accExtra = await httpReq(baseUrl, `/api/accounts/${accA.id}`, {
        method: 'PUT',
        token: userA.token,
        body: { name: 'Conta Normal', currentBalanceCents: 99999999 },
      });
      assert.strictEqual(accExtra.status, 400);

      const cxExtra = await httpReq(baseUrl, `/api/caixinhas/${cxPersonalId}`, {
        method: 'PUT',
        token: userA.token,
        body: { name: 'Cx Normal', ownerOverride: userC.user.id },
      });
      assert.strictEqual(cxExtra.status, 400);

      const protoRes = await httpReq(baseUrl, `/api/accounts/${accA.id}`, {
        method: 'PUT',
        token: userA.token,
        rawBody: '{"name":"Conta Proto","__proto__":{"polluted":true}}',
      });
      assert.strictEqual(protoRes.status, 400);
      assert.strictEqual(({} as any).polluted, undefined);
    });

    // 10. Garantia de que uma atualização inválida não altera parcialmente o registro
    await runCase('10. Atualização inválida não altera parcialmente nenhum campo do registro', async () => {
      const txBefore = { ...db.getTransactionById(personalTxId)! };
      const accBefore = { ...db.getAccountById(accA.id)! };
      const cxBefore = { ...db.getCaixinhaById(cxPersonalId)! };

      // Mistura campo válido (description/name) com campo proibido ou inválido
      const r1 = await httpReq(baseUrl, `/api/transactions/${personalTxId}`, {
        method: 'PUT',
        token: userA.token,
        body: { description: 'NAO_DEVE_SALVAR', amountCents: 99999, userId: userC.user.id },
      });
      assert.strictEqual(r1.status, 400);

      const r2 = await httpReq(baseUrl, `/api/transactions/${personalTxId}`, {
        method: 'PUT',
        token: userA.token,
        body: { description: 'NAO_DEVE_SALVAR_2', amountCents: -500 },
      });
      assert.strictEqual(r2.status, 400);

      const r3 = await httpReq(baseUrl, `/api/transactions/${personalTxId}`, {
        method: 'PUT',
        token: userA.token,
        body: { description: 'NAO_DEVE_SALVAR_3', accountId: accC.id },
      });
      assert.strictEqual(r3.status, 403);

      const r4 = await httpReq(baseUrl, `/api/accounts/${accA.id}`, {
        method: 'PUT',
        token: userA.token,
        body: { name: 'NAO_DEVE_SALVAR_ACC', createdAt: '2000-01-01' },
      });
      assert.strictEqual(r4.status, 400);

      const r5 = await httpReq(baseUrl, `/api/caixinhas/${cxPersonalId}`, {
        method: 'PUT',
        token: userA.token,
        body: { name: 'NAO_DEVE_SALVAR_CX', currentBalanceCents: -10 },
      });
      assert.strictEqual(r5.status, 400);

      // Chamada direta na camada DB também não deve mutar parcialmente
      const directRes = db.updateTransaction(userA.user.id, personalTxId, {
        description: 'NAO_DEVE_SALVAR_DB',
        userId: userC.user.id,
      } as any);
      assert.strictEqual(directRes, null);

      assert.deepStrictEqual(db.getTransactionById(personalTxId), txBefore);
      assert.deepStrictEqual(db.getAccountById(accA.id), accBefore);
      assert.deepStrictEqual(db.getCaixinhaById(cxPersonalId), cxBefore);
    });

    // 11. Garantia de comportamento legítimo + validação de referências e isolamento de terceiros
    await runCase('11. Comportamento legítimo (recorrência + isolamento de referências e terceiros)', async () => {
      // Cria série de 2 parcelas e edita com applyToFutureRecurrences = true
      const series = await httpReq(baseUrl, '/api/transactions/installments', {
        method: 'POST',
        token: userA.token,
        body: {
          description: 'Curso Online',
          amountCents: 10000,
          type: 'expense',
          categoryId: catExpA.id,
          accountId: accA.id,
          dueDate: '2026-11-20',
          status: 'pending',
          visibility: 'personal',
          totalInstallments: 2,
        },
      });
      assert.strictEqual(series.status, 201);
      const [p1, p2] = series.body.transactions;

      const updateFuture = await httpReq(baseUrl, `/api/transactions/${p1.id}`, {
        method: 'PUT',
        token: userA.token,
        body: {
          description: 'Curso Online Atualizado',
          amountCents: 12000,
          applyToFutureRecurrences: true,
        },
      });
      assert.strictEqual(updateFuture.status, 200);
      assert.strictEqual(db.getTransactionById(p1.id)!.amountCents, 12000);
      assert.strictEqual(db.getTransactionById(p2.id)!.amountCents, 12000);
      assert.strictEqual(db.getTransactionById(p2.id)!.description, 'Curso Online Atualizado');
      assert.strictEqual(db.getTransactionById(p2.id)!.installmentNumber, 2);

      // Bloqueia referência a categoria/conta/pagador de terceiro
      const badCat = await httpReq(baseUrl, `/api/transactions/${personalTxId}`, {
        method: 'PUT',
        token: userA.token,
        body: { categoryId: catExpC.id },
      });
      assert.strictEqual(badCat.status, 403);

      const badPayer = await httpReq(baseUrl, `/api/transactions/${sharedTxId}`, {
        method: 'PUT',
        token: userA.token,
        body: { paidByUserId: userC.user.id },
      });
      assert.strictEqual(badPayer.status, 403);

      const badActionAcc = await httpReq(baseUrl, `/api/caixinhas/${cxSharedId}/action`, {
        method: 'POST',
        token: userB.token,
        body: { action: 'deposit', amountCents: 1000, accountId: accC.id },
      });
      assert.strictEqual(badActionAcc.status, 403);

      // Terceiro C não consegue editar nem dar toggle-paid em registros de A+B
      const cEditTx = await httpReq(baseUrl, `/api/transactions/${sharedTxId}`, {
        method: 'PUT',
        token: userC.token,
        body: { description: 'Ataque C' },
      });
      assert.strictEqual(cEditTx.status, 404);

      const cToggle = await httpReq(baseUrl, `/api/transactions/${sharedTxId}/toggle-paid`, {
        method: 'PUT',
        token: userC.token,
      });
      assert.strictEqual(cToggle.status, 404);

      const cEditAcc = await httpReq(baseUrl, `/api/accounts/${accA.id}`, {
        method: 'PUT',
        token: userC.token,
        body: { name: 'Ataque C' },
      });
      assert.strictEqual(cEditAcc.status, 404);

      const cEditCx = await httpReq(baseUrl, `/api/caixinhas/${cxSharedId}`, {
        method: 'PUT',
        token: userC.token,
        body: { name: 'Ataque C' },
      });
      assert.strictEqual(cEditCx.status, 404);
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));

    if (hadDbFile && originalDbBytes) {
      fs.writeFileSync(DB_FILE, originalDbBytes);
    } else if (!hadDbFile && fs.existsSync(DB_FILE)) {
      fs.unlinkSync(DB_FILE);
    }
  }

  console.log(`\n==================================================`);
  console.log(`RESULTADO FASE 1.2: ${passed}/${total} suítes passaram!`);
  console.log(`==================================================\n`);

  if (passed !== total) {
    process.exit(1);
  }
}

runMassAssignmentTests().catch((err) => {
  console.error('Erro fatal nos testes:', err);
  process.exit(1);
});
