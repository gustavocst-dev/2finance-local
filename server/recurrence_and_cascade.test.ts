/**
 * Testes Automatizados — Fase 1.4: Recorrências, Parcelamentos e Operações em Cascata
 * Executa 100% em cópia isolada em diretório temporário sem tocar data/database.json.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AddressInfo } from 'node:net';
import { mock } from 'node:test';
import express from 'express';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), '2finance-phase14-'));
const isolatedDbFile = path.join(tmpDir, 'database.json');
fs.writeFileSync(
  isolatedDbFile,
  JSON.stringify(
    {
      users: [],
      sessions: [],
      spaces: [],
      accounts: [],
      categories: [],
      transactions: [],
      caixinhas: [],
      budgets: [],
      categoryRules: [],
    },
    null,
    2
  ),
  'utf-8'
);

// Configura o banco isolado ANTES de importar db.js e routes/api.js
process.env.TWO_FINANCE_DB_FILE = isolatedDbFile;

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
  options: { method?: string; token?: string; body?: unknown } = {}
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
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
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
  const res = await httpReq(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: {
      name: `Ficticio ${suffix}`,
      email: `fict_${suffix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}@example.test`,
      username: `fict_${suffix}_${Math.random().toString(36).slice(2, 7)}`,
      password: 'PasswordForte123!',
    },
  });
  assert.strictEqual(res.status, 201);
  return res.body as AuthResult;
}

async function runPhase14Tests() {
  console.log('=== INICIANDO TESTES FASE 1.4: RECORRÊNCIAS, PARCELAMENTOS E CASCATA (CÓPIA ISOLADA) ===\n');

  const { db, Database } = await import('./db.js');
  const { apiRouter } = await import('./routes/api.js');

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
    const userA = await registerUser(baseUrl, 'A');
    const userB = await registerUser(baseUrl, 'B');
    const userC = await registerUser(baseUrl, 'C');

    // Vincula espaço compartilhado AB
    const spaceRes = await httpReq(baseUrl, '/api/spaces/create', {
      method: 'POST',
      token: userA.token,
      body: { name: 'Espaço AB Fictício' },
    });
    assert.strictEqual(spaceRes.status, 201);
    const spaceABId = spaceRes.body.space.id as string;

    const joinRes = await httpReq(baseUrl, '/api/spaces/join', {
      method: 'POST',
      token: userB.token,
      body: { inviteCode: spaceRes.body.space.inviteCode },
    });
    assert.strictEqual(joinRes.status, 200);

    const accA = (await httpReq(baseUrl, '/api/accounts', { token: userA.token })).body.accounts[0];
    const accA2 = (
      await httpReq(baseUrl, '/api/accounts', {
        method: 'POST',
        token: userA.token,
        body: { name: 'Cartão A2', institution: 'Itaú', type: 'checking', initialBalanceCents: 50000 },
      })
    ).body.account;
    const accB = (await httpReq(baseUrl, '/api/accounts', { token: userB.token })).body.accounts[0];

    const catsA = (await httpReq(baseUrl, '/api/categories', { token: userA.token })).body.categories;
    const catsB = (await httpReq(baseUrl, '/api/categories', { token: userB.token })).body.categories;
    const catsC = (await httpReq(baseUrl, '/api/categories', { token: userC.token })).body.categories;

    const catA1 = catsA.find((c: any) => c.type === 'expense');
    const catA2 = catsA.filter((c: any) => c.type === 'expense')[1] || catA1;
    const catB1 = catsB.find((c: any) => c.type === 'expense');
    const catC1 = catsC.find((c: any) => c.type === 'expense');

    // -------------------------------------------------------------
    // 1. Vínculo de série definido pelo servidor e rejeição de entradas inválidas
    // -------------------------------------------------------------
    await runCase('1. Servidor define parentRecurrenceId e rejeita vínculo forjado ou parâmetros inválidos', async () => {
      const single = await httpReq(baseUrl, '/api/transactions', {
        method: 'POST',
        token: userA.token,
        body: {
          description: 'Avulsa tentando forjar série',
          amountCents: 3500,
          type: 'expense',
          categoryId: catA1.id,
          accountId: accA.id,
          dueDate: '2026-11-05',
          parentRecurrenceId: 'rec_forjado',
          isRecurring: true,
          installmentNumber: 1,
          totalInstallments: 5,
        },
      });
      assert.strictEqual(single.status, 201);
      assert.strictEqual(single.body.transaction.parentRecurrenceId, undefined);
      assert.strictEqual(single.body.transaction.installmentNumber, undefined);
      assert.strictEqual(single.body.transaction.totalInstallments, undefined);

      // Rejeita totalInstallments = 0 ou 1 ou > 60 ou totalAmountCents < parcelas
      for (const badPayload of [
        { totalInstallments: 0, amountCents: 1000 },
        { totalInstallments: 1, amountCents: 1000 },
        { totalInstallments: 61, amountCents: 1000 },
        { totalInstallments: 3, amountCents: 100, totalAmountCents: 2 },
      ]) {
        const bad = await httpReq(baseUrl, '/api/transactions/installments', {
          method: 'POST',
          token: userA.token,
          body: {
            description: 'Inválida',
            type: 'expense',
            categoryId: catA1.id,
            accountId: accA.id,
            dueDate: '2026-11-10',
            ...badPayload,
          },
        });
        assert.strictEqual(bad.status, 400);
      }

      // Parcelamento válido com resto e tentativa de forjar parentRecurrenceId
      const inst = await httpReq(baseUrl, '/api/transactions/installments', {
        method: 'POST',
        token: userA.token,
        body: {
          description: 'Notebook',
          amountCents: 3333,
          totalAmountCents: 10000,
          totalInstallments: 3,
          type: 'expense',
          categoryId: catA1.id,
          accountId: accA.id,
          dueDate: '2026-11-10',
          parentRecurrenceId: 'rec_atacante',
        },
      });
      assert.strictEqual(inst.status, 201);
      const txs = inst.body.transactions;
      assert.strictEqual(txs.length, 3);
      assert.ok(txs[0].parentRecurrenceId.startsWith('rec_'));
      assert.notStrictEqual(txs[0].parentRecurrenceId, 'rec_atacante');
      assert.strictEqual(txs[0].parentRecurrenceId, txs[1].parentRecurrenceId);
      assert.strictEqual(txs[0].parentRecurrenceId, txs[2].parentRecurrenceId);
      assert.strictEqual(txs[0].amountCents + txs[1].amountCents + txs[2].amountCents, 10000);
    });

    // -------------------------------------------------------------
    // 2. Edição de um único lançamento vs aplicação a ocorrências futuras (preservando anteriores e outra série)
    // -------------------------------------------------------------
    await runCase('2. Edição unitária e em cascata futura preservam anteriores e outra série', async () => {
      const s1Res = await httpReq(baseUrl, '/api/transactions/installments', {
        method: 'POST',
        token: userA.token,
        body: {
          description: 'Série Um',
          amountCents: 20000,
          totalInstallments: 3,
          type: 'expense',
          categoryId: catA1.id,
          accountId: accA.id,
          dueDate: '2026-11-10',
          status: 'paid',
          visibility: 'personal',
        },
      });
      assert.strictEqual(s1Res.status, 201);
      const [s1p1, s1p2, s1p3] = s1Res.body.transactions;

      // Segunda série paralela do mesmo usuário
      const s2Res = await httpReq(baseUrl, '/api/transactions/installments', {
        method: 'POST',
        token: userA.token,
        body: {
          description: 'Série Dois',
          amountCents: 15000,
          totalInstallments: 2,
          type: 'expense',
          categoryId: catA1.id,
          accountId: accA.id,
          dueDate: '2026-11-10',
          status: 'pending',
          visibility: 'personal',
        },
      });
      assert.strictEqual(s2Res.status, 201);
      const [s2p1, s2p2] = s2Res.body.transactions;

      // 2a. Edição somente do lançamento s1p2 (applyToFutureRecurrences: false)
      const editSingle = await httpReq(baseUrl, `/api/transactions/${s1p2.id}`, {
        method: 'PUT',
        token: userA.token,
        body: {
          description: 'Série Um P2 Isolada',
          amountCents: 21000,
          applyToFutureRecurrences: false,
        },
      });
      assert.strictEqual(editSingle.status, 200);
      assert.strictEqual(db.getTransactionById(s1p1.id)!.amountCents, 20000);
      assert.strictEqual(db.getTransactionById(s1p2.id)!.amountCents, 21000);
      assert.strictEqual(db.getTransactionById(s1p3.id)!.amountCents, 20000);

      // 2b. Edição em cascata a partir de s1p2 (applyToFutureRecurrences: true)
      const editFuture = await httpReq(baseUrl, `/api/transactions/${s1p2.id}`, {
        method: 'PUT',
        token: userA.token,
        body: {
          description: 'Série Um Nova',
          amountCents: 25000,
          categoryId: catA2.id,
          accountId: accA2.id,
          status: 'paid',
          applyToFutureRecurrences: true,
        },
      });
      assert.strictEqual(editFuture.status, 200);

      // s1p1 (anterior) preservado
      assert.strictEqual(db.getTransactionById(s1p1.id)!.amountCents, 20000);
      assert.strictEqual(db.getTransactionById(s1p1.id)!.description, 'Série Um (1/3)');
      assert.strictEqual(db.getTransactionById(s1p1.id)!.accountId, accA.id);

      // s1p2 e s1p3 atualizados nos campos propagáveis, mantendo data/parcela/status próprio de s1p3
      assert.strictEqual(db.getTransactionById(s1p2.id)!.amountCents, 25000);
      assert.strictEqual(db.getTransactionById(s1p2.id)!.status, 'paid');
      assert.strictEqual(db.getTransactionById(s1p3.id)!.amountCents, 25000);
      assert.strictEqual(db.getTransactionById(s1p3.id)!.description, 'Série Um Nova');
      assert.strictEqual(db.getTransactionById(s1p3.id)!.categoryId, catA2.id);
      assert.strictEqual(db.getTransactionById(s1p3.id)!.accountId, accA2.id);
      assert.strictEqual(db.getTransactionById(s1p3.id)!.status, 'pending');
      assert.strictEqual(db.getTransactionById(s1p3.id)!.dueDate, s1p3.dueDate);
      assert.strictEqual(db.getTransactionById(s1p3.id)!.installmentNumber, 3);

      // Série Dois intacta
      assert.strictEqual(db.getTransactionById(s2p1.id)!.amountCents, 15000);
      assert.strictEqual(db.getTransactionById(s2p2.id)!.amountCents, 15000);
    });

    // -------------------------------------------------------------
    // 3. Exclusão unitária, em cascata futura e desempate na mesma data
    // -------------------------------------------------------------
    await runCase('3. Exclusão unitária e em cascata futura preservam anteriores, mesma data menor e outra série', async () => {
      const ser = await httpReq(baseUrl, '/api/transactions/installments', {
        method: 'POST',
        token: userA.token,
        body: {
          description: 'Assinatura Anual',
          amountCents: 9900,
          totalInstallments: 4,
          type: 'expense',
          categoryId: catA1.id,
          accountId: accA.id,
          dueDate: '2026-08-10',
          visibility: 'personal',
        },
      });
      const [p1, p2, p3, p4] = ser.body.transactions;

      const otherSer = await httpReq(baseUrl, '/api/transactions/installments', {
        method: 'POST',
        token: userA.token,
        body: {
          description: 'Outra Série',
          amountCents: 5000,
          totalInstallments: 2,
          type: 'expense',
          categoryId: catA1.id,
          accountId: accA.id,
          dueDate: '2026-09-10',
          visibility: 'personal',
        },
      });
      const [o1, o2] = otherSer.body.transactions;

      // Exclui apenas p4 (deleteFuture=false)
      const delSingle = await httpReq(baseUrl, `/api/transactions/${p4.id}?deleteFuture=false`, {
        method: 'DELETE',
        token: userA.token,
      });
      assert.strictEqual(delSingle.status, 200);
      assert.strictEqual(delSingle.body.deletedCount, 1);
      assert.strictEqual(db.getTransactionById(p4.id), null);
      assert.ok(db.getTransactionById(p1.id));
      assert.ok(db.getTransactionById(p2.id));
      assert.ok(db.getTransactionById(p3.id));

      // Coloca p1 e p2 com a mesma data para testar desempate por installmentNumber
      await httpReq(baseUrl, `/api/transactions/${p2.id}`, {
        method: 'PUT',
        token: userA.token,
        body: { dueDate: p1.dueDate, applyToFutureRecurrences: false },
      });

      // Exclui p2 e futuras (deleteFuture=true) -> remove p2 e p3, preserva p1 e Outra Série
      const delFuture = await httpReq(baseUrl, `/api/transactions/${p2.id}?deleteFuture=true`, {
        method: 'DELETE',
        token: userA.token,
      });
      assert.strictEqual(delFuture.status, 200);
      assert.strictEqual(delFuture.body.deletedCount, 2);
      assert.ok(db.getTransactionById(p1.id), 'Parcela 1 anterior preservada mesmo em empate de data');
      assert.strictEqual(db.getTransactionById(p2.id), null);
      assert.strictEqual(db.getTransactionById(p3.id), null);
      assert.ok(db.getTransactionById(o1.id), 'Outra série preservada');
      assert.ok(db.getTransactionById(o2.id), 'Outra série preservada');

      // Rejeita deleteFuture inválido
      const badQuery = await httpReq(baseUrl, `/api/transactions/${p1.id}?deleteFuture=sim`, {
        method: 'DELETE',
        token: userA.token,
      });
      assert.strictEqual(badQuery.status, 400);
      assert.ok(db.getTransactionById(p1.id));
    });

    // -------------------------------------------------------------
    // 4. Séries pessoais vs compartilhadas, isolamento entre usuários e escopo cruzado
    // -------------------------------------------------------------
    await runCase('4. Acesso esperado em séries pessoais/compartilhadas e isolamento de escopo/terceiros', async () => {
      const sharedSer = await httpReq(baseUrl, '/api/transactions/installments', {
        method: 'POST',
        token: userA.token,
        body: {
          description: 'Sofá Casal',
          amountCents: 40000,
          totalInstallments: 3,
          type: 'expense',
          categoryId: catA1.id,
          accountId: accA.id,
          dueDate: '2026-11-20',
          visibility: 'shared',
          paidByUserId: userA.user.id,
        },
      });
      assert.strictEqual(sharedSer.status, 201);
      const [sp1, sp2, sp3] = sharedSer.body.transactions;
      assert.strictEqual(sp1.spaceId, spaceABId);

      // Parceiro B edita em cascata usando sua própria categoria/conta autorizada
      const bCascadeEdit = await httpReq(baseUrl, `/api/transactions/${sp2.id}`, {
        method: 'PUT',
        token: userB.token,
        body: {
          description: 'Sofá Casal Atualizado por B',
          amountCents: 41000,
          categoryId: catB1.id,
          accountId: accB.id,
          applyToFutureRecurrences: true,
        },
      });
      assert.strictEqual(bCascadeEdit.status, 200);
      assert.strictEqual(db.getTransactionById(sp1.id)!.amountCents, 40000);
      assert.strictEqual(db.getTransactionById(sp2.id)!.amountCents, 41000);
      assert.strictEqual(db.getTransactionById(sp3.id)!.amountCents, 41000);
      assert.strictEqual(db.getTransactionById(sp3.id)!.categoryId, catB1.id);

      // Terceiro C bloqueado em edição/exclusão em cascata da série compartilhada de AB
      const cCascadePut = await httpReq(baseUrl, `/api/transactions/${sp1.id}`, {
        method: 'PUT',
        token: userC.token,
        body: { description: 'Invasão C', applyToFutureRecurrences: true },
      });
      assert.strictEqual(cCascadePut.status, 404);

      const cCascadeDel = await httpReq(baseUrl, `/api/transactions/${sp1.id}?deleteFuture=true`, {
        method: 'DELETE',
        token: userC.token,
      });
      assert.strictEqual(cCascadeDel.status, 404);

      // Parceiro B bloqueado em série pessoal de A
      const personalA = await httpReq(baseUrl, '/api/transactions/installments', {
        method: 'POST',
        token: userA.token,
        body: {
          description: 'Curso Privado A',
          amountCents: 10000,
          totalInstallments: 2,
          type: 'expense',
          categoryId: catA1.id,
          accountId: accA.id,
          dueDate: '2026-11-25',
          visibility: 'personal',
        },
      });
      const [pa1, pa2] = personalA.body.transactions;

      const bTouchPersonalA = await httpReq(baseUrl, `/api/transactions/${pa1.id}`, {
        method: 'PUT',
        token: userB.token,
        body: { description: 'Invasão B', applyToFutureRecurrences: true },
      });
      assert.strictEqual(bTouchPersonalA.status, 404);
      assert.strictEqual(db.getTransactionById(pa2.id)!.description, 'Curso Privado A (2/2)');

      // Mesmo se um registro estranho no arquivo tiver o mesmo parentRecurrenceId em outra visibilidade/usuário,
      // a cascata nunca o atinge
      const foreignSameSeries = db.createTransaction(userC.user.id, {
        description: 'Registro C com parentRecurrenceId igual',
        amountCents: 7777,
        type: 'expense',
        categoryId: catC1.id,
        accountId: accA.id,
        dueDate: '2026-12-20',
        status: 'pending',
        visibility: 'personal',
        parentRecurrenceId: sp1.parentRecurrenceId,
      });

      // Parceiro B exclui sp3 (futuro da série compartilhada) -> C permanece intocado
      const bDelSp3 = await httpReq(baseUrl, `/api/transactions/${sp3.id}?deleteFuture=true`, {
        method: 'DELETE',
        token: userB.token,
      });
      assert.strictEqual(bDelSp3.status, 200);
      assert.strictEqual(db.getTransactionById(sp3.id), null);
      assert.ok(db.getTransactionById(foreignSameSeries.id), 'Registro de outro escopo/usuário não é afetado');

      // Após desvincular espaço AB, B não pode mais editar nem excluir sp1/sp2 de A
      await httpReq(baseUrl, '/api/spaces/unlink', { method: 'POST', token: userB.token });
      const bAfterUnlink = await httpReq(baseUrl, `/api/transactions/${sp1.id}?deleteFuture=true`, {
        method: 'DELETE',
        token: userB.token,
      });
      assert.strictEqual(bAfterUnlink.status, 404);
      assert.ok(db.getTransactionById(sp1.id));
      assert.ok(db.getTransactionById(sp2.id));
    });

    // -------------------------------------------------------------
    // 5. Compatibilidade com parcelas legadas válidas
    // -------------------------------------------------------------
    await runCase('5. Parcelas legadas válidas funcionam em edição simples, cascata futura e exclusão', async () => {
      const legacy1 = db.createTransaction(userA.user.id, {
        description: 'Parcela Legada (1/3)',
        amountCents: 8000,
        type: 'expense',
        categoryId: catA1.id,
        accountId: accA.id,
        dueDate: '2026-09-10',
        status: 'paid',
        visibility: 'personal',
        installmentNumber: 1,
        totalInstallments: 3,
        parentRecurrenceId: 'legacy_rec_001',
      });
      const legacy2 = db.createTransaction(userA.user.id, {
        description: 'Parcela Legada (2/3)',
        amountCents: 8000,
        type: 'expense',
        categoryId: catA1.id,
        accountId: accA.id,
        dueDate: '2026-10-10',
        status: 'pending',
        visibility: 'personal',
        installmentNumber: 2,
        totalInstallments: 3,
        parentRecurrenceId: 'legacy_rec_001',
      });
      const legacy3 = db.createTransaction(userA.user.id, {
        description: 'Parcela Legada (3/3)',
        amountCents: 8000,
        type: 'expense',
        categoryId: catA1.id,
        accountId: accA.id,
        dueDate: '2026-11-10',
        status: 'pending',
        visibility: 'personal',
        installmentNumber: 3,
        totalInstallments: 3,
        parentRecurrenceId: 'legacy_rec_001',
      });

      const updLegacy = await httpReq(baseUrl, `/api/transactions/${legacy2.id}`, {
        method: 'PUT',
        token: userA.token,
        body: {
          description: 'Parcela Legada Ajustada',
          amountCents: 8500,
          applyToFutureRecurrences: true,
        },
      });
      assert.strictEqual(updLegacy.status, 200);
      assert.strictEqual(db.getTransactionById(legacy1.id)!.amountCents, 8000);
      assert.strictEqual(db.getTransactionById(legacy2.id)!.amountCents, 8500);
      assert.strictEqual(db.getTransactionById(legacy3.id)!.amountCents, 8500);

      const delLegacy = await httpReq(baseUrl, `/api/transactions/${legacy2.id}?deleteFuture=true`, {
        method: 'DELETE',
        token: userA.token,
      });
      assert.strictEqual(delLegacy.status, 200);
      assert.strictEqual(delLegacy.body.deletedCount, 2);
      assert.ok(db.getTransactionById(legacy1.id));
      assert.strictEqual(db.getTransactionById(legacy2.id), null);
      assert.strictEqual(db.getTransactionById(legacy3.id), null);
    });

    // -------------------------------------------------------------
    // 6. Atomicidade e rollback em falha de validação ou falha de gravação em lote
    // -------------------------------------------------------------
    await runCase('6. Falha de validação ou falha de gravação mantém memória e arquivo 100% íntegros (rollback)', async () => {
      const atomicSer = await httpReq(baseUrl, '/api/transactions/installments', {
        method: 'POST',
        token: userA.token,
        body: {
          description: 'Série Atômica',
          amountCents: 12000,
          totalInstallments: 3,
          type: 'expense',
          categoryId: catA1.id,
          accountId: accA.id,
          dueDate: '2026-11-05',
          visibility: 'personal',
        },
      });
      assert.strictEqual(atomicSer.status, 201);
      const [a1, a2, a3] = atomicSer.body.transactions;

      // 6a. Falha de validação (categoria de terceiro C) não altera parcialmente nenhum item
      const beforeValidationFail = fs.readFileSync(isolatedDbFile, 'utf-8');
      const badRef = await httpReq(baseUrl, `/api/transactions/${a1.id}`, {
        method: 'PUT',
        token: userA.token,
        body: {
          description: 'Não deve aplicar',
          amountCents: 99999,
          categoryId: catC1.id,
          applyToFutureRecurrences: true,
        },
      });
      assert.strictEqual(badRef.status, 403);
      assert.strictEqual(db.getTransactionById(a1.id)!.amountCents, 12000);
      assert.strictEqual(db.getTransactionById(a2.id)!.amountCents, 12000);
      assert.strictEqual(db.getTransactionById(a3.id)!.amountCents, 12000);
      assert.strictEqual(fs.readFileSync(isolatedDbFile, 'utf-8'), beforeValidationFail);

      // 6b. Simula falha de gravação no disco (EIO em fs.renameSync)
      const origRenameSync = fs.renameSync;
      const diskBeforeWriteFail = fs.readFileSync(isolatedDbFile, 'utf-8');
      const countBeforeWriteFail = db.getTransactions(userA.user.id, undefined, null, 'me').length;

      try {
        (fs as any).renameSync = () => {
          throw new Error('EIO: simulated disk write failure');
        };

        // Criação em lote falhando na gravação -> HTTP 500 + rollback completo em memória e disco
        const failCreateBatch = await httpReq(baseUrl, '/api/transactions/installments', {
          method: 'POST',
          token: userA.token,
          body: {
            description: 'Não Persistida',
            amountCents: 5000,
            totalInstallments: 3,
            type: 'expense',
            categoryId: catA1.id,
            accountId: accA.id,
            dueDate: '2026-12-01',
          },
        });
        assert.strictEqual(failCreateBatch.status, 500);
        assert.strictEqual(db.getTransactions(userA.user.id, undefined, null, 'me').length, countBeforeWriteFail);
        assert.strictEqual(fs.readFileSync(isolatedDbFile, 'utf-8'), diskBeforeWriteFail);

        // Edição em cascata falhando na gravação -> HTTP 500 + rollback de a1, a2, a3
        const failUpdateCascade = await httpReq(baseUrl, `/api/transactions/${a1.id}`, {
          method: 'PUT',
          token: userA.token,
          body: {
            description: 'Alteração Que Falhou',
            amountCents: 77777,
            applyToFutureRecurrences: true,
          },
        });
        assert.strictEqual(failUpdateCascade.status, 500);
        assert.strictEqual(db.getTransactionById(a1.id)!.amountCents, 12000);
        assert.strictEqual(db.getTransactionById(a2.id)!.amountCents, 12000);
        assert.strictEqual(db.getTransactionById(a3.id)!.amountCents, 12000);
        assert.strictEqual(db.getTransactionById(a1.id)!.description, 'Série Atômica (1/3)');
        assert.strictEqual(fs.readFileSync(isolatedDbFile, 'utf-8'), diskBeforeWriteFail);

        // Exclusão em cascata falhando na gravação -> HTTP 500 + rollback de a1, a2, a3
        const failDeleteCascade = await httpReq(baseUrl, `/api/transactions/${a1.id}?deleteFuture=true`, {
          method: 'DELETE',
          token: userA.token,
        });
        assert.strictEqual(failDeleteCascade.status, 500);
        assert.ok(db.getTransactionById(a1.id));
        assert.ok(db.getTransactionById(a2.id));
        assert.ok(db.getTransactionById(a3.id));
        assert.strictEqual(fs.readFileSync(isolatedDbFile, 'utf-8'), diskBeforeWriteFail);
      } finally {
        (fs as any).renameSync = origRenameSync;
      }

      // Garante que não sobrou nenhum arquivo .tmp.* no diretório isolado
      const leftoverTmps = fs.readdirSync(tmpDir).filter((f) => f.includes('.tmp.'));
      assert.strictEqual(leftoverTmps.length, 0, 'Arquivos temporários limpos após falha de gravação');
    });

    async function createPrivateSeries() {
      const result = await httpReq(baseUrl, '/api/transactions/installments', {
        method: 'POST',
        token: userA.token,
        body: {
          description: 'Série de validação',
          amountCents: 1200,
          categoryId: catA1.id,
          accountId: accA.id,
          dueDate: '2026-11-08',
          totalInstallments: 3,
        },
      });
      assert.strictEqual(result.status, 201);
      return result.body.transactions as Array<{ id: string; description: string; amountCents: number }>;
    }

    await runCase('7. Valores abaixo de um centavo não são gravados em edição unitária ou em cascata', async () => {
      const [first, second, third] = await createPrivateSeries();
      const before = fs.readFileSync(isolatedDbFile, 'utf-8');
      for (const applyToFutureRecurrences of [false, true]) {
        const response = await httpReq(baseUrl, `/api/transactions/${second.id}`, {
          method: 'PUT',
          token: userA.token,
          body: { amountCents: 0.4, applyToFutureRecurrences },
        });
        assert.strictEqual(response.status, 400);
        assert.deepStrictEqual(
          [first, second, third].map(({ id }) => db.getTransactionById(id)?.amountCents),
          [1200, 1200, 1200]
        );
        assert.strictEqual(fs.readFileSync(isolatedDbFile, 'utf-8'), before);
      }
    });

    await runCase('8. Correção pelo assistente respeita o escopo e afeta uma única ocorrência', async () => {
      const [first, second] = await createPrivateSeries();
      const { processAssistantMessage } = await import('./assistantService.js');
      const owner = db.getUserById(userA.user.id)!;
      const other = db.getUserById(userC.user.id)!;
      const originalKey = process.env.GEMINI_API_KEY;
      process.env.GEMINI_API_KEY = 'fixture-only';
      let modelCalls = 0;
      const fetchMock = mock.method(globalThis, 'fetch', async (input: Parameters<typeof fetch>[0]) => {
        const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
        if (url.hostname === 'api.bcb.gov.br') {
          return Response.json([{ valor: '11.25' }]);
        }
        assert.strictEqual(url.hostname, 'generativelanguage.googleapis.com');
        modelCalls++;
        return Response.json({
          candidates: [{
            content: {
              role: 'model',
              parts: [{ text: JSON.stringify({
                intent: 'correction',
                replyMessage: 'Solicitação de correção',
                targetTransactionIdToCorrect: first.id,
                transactionData: { description: 'Descrição corrigida' },
              }) }],
            },
          }],
        });
      });
      try {
        const message = 'Ajuste a descrição conforme solicitado';
        const before = fs.readFileSync(isolatedDbFile, 'utf-8');
        const rejected = await processAssistantMessage(other, message, '2026-11', '2026-11-08', 'me');
        assert.strictEqual(rejected.actionTaken, 'none');
        assert.strictEqual(fs.readFileSync(isolatedDbFile, 'utf-8'), before);
        const accepted = await processAssistantMessage(owner, message, '2026-11', '2026-11-08', 'me');
        assert.strictEqual(accepted.actionTaken, 'prepared_transaction');
        assert.strictEqual(fs.readFileSync(isolatedDbFile, 'utf-8'), before);
        assert.strictEqual(modelCalls, 2);
        fetchMock.mock.restore();
        const approval = await httpReq(baseUrl, '/api/assistant/confirm-draft', {
          method: 'POST', token: userA.token, body: { draft: accepted.preparedDraft },
        });
        assert.strictEqual(approval.status, 200);
        assert.strictEqual(approval.body.actionTaken, 'corrected_transaction');
        assert.strictEqual(db.getTransactionById(first.id)?.description, 'Descrição corrigida');
        assert.strictEqual(db.getTransactionById(second.id)?.description, second.description);
      } finally {
        mock.restoreAll();
        if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
        else process.env.GEMINI_API_KEY = originalKey;
      }
    });

    await runCase('9. Negar autorização à última ocorrência impede a edição e a exclusão de toda a cascata', async () => {
      const series = await createPrivateSeries();
      const [first, , last] = series;
      const before = fs.readFileSync(isolatedDbFile, 'utf-8');
      const originalCanAccess = db.canAccessTransaction.bind(db);
      const checked = new Set<string>();
      const accessMock = mock.method(Database.prototype, 'canAccessTransaction', (userId: string, transaction: Parameters<typeof db.canAccessTransaction>[1]) => {
        checked.add(transaction.id);
        return transaction.id !== last.id && originalCanAccess(userId, transaction);
      });
      try {
        for (const method of ['PUT', 'DELETE']) {
          checked.clear();
          const deleting = method === 'DELETE';
          const response = await httpReq(baseUrl, `/api/transactions/${first.id}${deleting ? '?deleteFuture=true' : ''}`, {
            method,
            token: userA.token,
            body: deleting ? undefined : { amountCents: 2300, applyToFutureRecurrences: true },
          });
          assert.strictEqual(response.status, 403);
          assert.deepStrictEqual(checked, new Set(series.map(({ id }) => id)));
          assert.deepStrictEqual(series.map(({ id }) => db.getTransactionById(id)?.amountCents), [1200, 1200, 1200]);
          assert.strictEqual(fs.readFileSync(isolatedDbFile, 'utf-8'), before);
        }
      } finally {
        accessMock.mock.restore();
      }
    });

    console.log(`\n==================================================`);
    console.log(`RESULTADO FASE 1.4: ${passed}/${total} cenários passaram!`);
    console.log(`==================================================\n`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runPhase14Tests().catch((err) => {
  console.error('❌ Erro fatal nos testes da Fase 1.4:', err);
  fs.rmSync(tmpDir, { recursive: true, force: true });
  process.exit(1);
});
