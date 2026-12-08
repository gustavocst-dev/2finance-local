/**
 * Testes Automatizados de Isolamento de Dados e Referências (FASE 1.3)
 * Cobre orçamentos, categorias, regras de categorização, contas, lançamentos,
 * caixinhas, espaços compartilhados, perfil, importação de extratos e assistente.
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
  const email = `iso_${suffix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}@test.com`;
  const username = `iso_${suffix}_${Math.random().toString(36).slice(2, 7)}`;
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

async function runIsolationAndReferenceTests() {
  console.log('=== INICIANDO TESTES DE ISOLAMENTO DE DADOS E REFERÊNCIAS (FASE 1.3) ===\n');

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
    // Setup: Casal A + B, Terceiro C (com espaço próprio CD com D) e Usuário E sem espaço
    const userA = await registerUser(baseUrl, 'A');
    const userB = await registerUser(baseUrl, 'B');
    const userC = await registerUser(baseUrl, 'C');
    const userD = await registerUser(baseUrl, 'D');
    const userE = await registerUser(baseUrl, 'E');

    // Espaço AB
    const spAB = await httpReq(baseUrl, '/api/spaces/create', {
      method: 'POST',
      token: userA.token,
      body: { name: 'Espaço AB' },
    });
    assert.strictEqual(spAB.status, 201);
    const spaceABId = spAB.body.space.id as string;
    const joinB = await httpReq(baseUrl, '/api/spaces/join', {
      method: 'POST',
      token: userB.token,
      body: { inviteCode: spAB.body.space.inviteCode },
    });
    assert.strictEqual(joinB.status, 200);

    // Espaço CD
    const spCD = await httpReq(baseUrl, '/api/spaces/create', {
      method: 'POST',
      token: userC.token,
      body: { name: 'Espaço CD' },
    });
    assert.strictEqual(spCD.status, 201);
    const spaceCDId = spCD.body.space.id as string;
    const joinD = await httpReq(baseUrl, '/api/spaces/join', {
      method: 'POST',
      token: userD.token,
      body: { inviteCode: spCD.body.space.inviteCode },
    });
    assert.strictEqual(joinD.status, 200);

    // Contas e Categorias próprias de A, B e C
    const accA = (
      await httpReq(baseUrl, '/api/accounts', {
        method: 'POST',
        token: userA.token,
        body: { name: 'Cofre Exclusivo A', institution: 'Banco A', type: 'checking', initialBalanceCents: 123400 },
      })
    ).body.account;
    const accB = (await httpReq(baseUrl, '/api/accounts', { token: userB.token })).body.accounts[0];
    const accC = (await httpReq(baseUrl, '/api/accounts', { token: userC.token })).body.accounts[0];

    const catListA = (await httpReq(baseUrl, '/api/categories', { token: userA.token })).body.categories;
    const catListB = (await httpReq(baseUrl, '/api/categories', { token: userB.token })).body.categories;
    const catListC = (await httpReq(baseUrl, '/api/categories', { token: userC.token })).body.categories;

    const catExpA = catListA.find((c: any) => c.type === 'expense');
    const catExpB = catListB.find((c: any) => c.type === 'expense');
    const catExpC = catListC.find((c: any) => c.type === 'expense');

    // A cria categoria customizada, regra de categorização e orçamento pessoal
    const customCatARes = await httpReq(baseUrl, '/api/categories', {
      method: 'POST',
      token: userA.token,
      body: { name: 'Secreta A', type: 'expense' },
    });
    assert.strictEqual(customCatARes.status, 201);
    const customCatAId = customCatARes.body.category.id as string;

    const ruleARes = await httpReq(baseUrl, '/api/categories/rules', {
      method: 'POST',
      token: userA.token,
      body: { keyword: 'loja secreta a', categoryId: customCatAId },
    });
    assert.strictEqual(ruleARes.status, 200);

    const budgetARes = await httpReq(baseUrl, '/api/budgets', {
      method: 'POST',
      token: userA.token,
      body: { month: '2026-11', categoryId: catExpA.id, plannedAmountCents: 180000 },
    });
    assert.strictEqual(budgetARes.status, 200);

    // A cria transação pessoal, transação compartilhada e parcelamento pessoal
    const txPersonalA = (
      await httpReq(baseUrl, '/api/transactions', {
        method: 'POST',
        token: userA.token,
        body: {
          description: 'Compra Pessoal Exclusiva A',
          amountCents: 42000,
          type: 'expense',
          categoryId: catExpA.id,
          accountId: accA.id,
          dueDate: '2026-11-10',
          status: 'paid',
          visibility: 'personal',
        },
      })
    ).body.transaction;

    const txSharedAB = (
      await httpReq(baseUrl, '/api/transactions', {
        method: 'POST',
        token: userA.token,
        body: {
          description: 'Supermercado Casal AB',
          amountCents: 30000,
          type: 'expense',
          categoryId: catExpA.id,
          accountId: accA.id,
          dueDate: '2026-11-12',
          status: 'paid',
          visibility: 'shared',
          paidByUserId: userA.user.id,
        },
      })
    ).body.transaction;

    const instPersonalARes = await httpReq(baseUrl, '/api/transactions/installments', {
      method: 'POST',
      token: userA.token,
      body: {
        description: 'Notebook Pessoal A',
        amountCents: 50000,
        totalInstallments: 2,
        type: 'expense',
        categoryId: catExpA.id,
        accountId: accA.id,
        dueDate: '2026-11-15',
        status: 'pending',
        visibility: 'personal',
      },
    });
    assert.strictEqual(instPersonalARes.status, 201);
    const instPersonalA1 = instPersonalARes.body.transactions[0];

    // A cria caixinha pessoal e caixinha compartilhada
    const cxPersonalA = (
      await httpReq(baseUrl, '/api/caixinhas', {
        method: 'POST',
        token: userA.token,
        body: {
          name: 'Reserva Secreta A',
          institution: 'Nubank',
          currentBalanceCents: 900000,
          yieldRule: 'cdi',
          cdiPercentage: 100,
          visibility: 'personal',
        },
      })
    ).body.caixinha;

    const cxSharedAB = (
      await httpReq(baseUrl, '/api/caixinhas', {
        method: 'POST',
        token: userA.token,
        body: {
          name: 'Viagem Casal AB',
          institution: 'Inter',
          currentBalanceCents: 400000,
          yieldRule: 'cdi',
          cdiPercentage: 105,
          visibility: 'shared',
        },
      })
    ).body.caixinha;

    // -------------------------------------------------------------
    // CENÁRIO 1: Usuário A acessando os próprios registros
    // -------------------------------------------------------------
    await runCase('Cenário 1: Usuário A acessa seus próprios registros completos', async () => {
      const txRes = await httpReq(baseUrl, '/api/transactions?month=2026-11&viewMode=me', { token: userA.token });
      assert.strictEqual(txRes.status, 200);
      assert.ok(txRes.body.transactions.some((t: any) => t.id === txPersonalA.id));
      assert.ok(txRes.body.transactions.some((t: any) => t.id === txSharedAB.id));

      const bdgRes = await httpReq(baseUrl, '/api/budgets?month=2026-11&viewMode=me', { token: userA.token });
      assert.strictEqual(bdgRes.status, 200);
      assert.strictEqual(bdgRes.body.budgets.length, 1);
      assert.strictEqual(bdgRes.body.budgets[0].categoryId, catExpA.id);

      const rulesRes = await httpReq(baseUrl, '/api/categories/rules', { token: userA.token });
      assert.strictEqual(rulesRes.status, 200);
      assert.ok(rulesRes.body.rules.some((r: any) => r.keyword === 'loja secreta a'));

      const sumRes = await httpReq(baseUrl, '/api/summary?month=2026-11&viewMode=me', { token: userA.token });
      assert.strictEqual(sumRes.status, 200);
      assert.strictEqual(sumRes.body.summary.caixinhasTotalCents, 1300000);
    });

    // -------------------------------------------------------------
    // CENÁRIO 2: Parceiro B acessando registros compartilhados autorizados
    // -------------------------------------------------------------
    await runCase('Cenário 2: Parceiro B acessa transações, caixinhas e resumo compartilhado de AB', async () => {
      const txRes = await httpReq(baseUrl, '/api/transactions?month=2026-11&viewMode=shared', { token: userB.token });
      assert.strictEqual(txRes.status, 200);
      assert.ok(txRes.body.transactions.some((t: any) => t.id === txSharedAB.id));

      const cxRes = await httpReq(baseUrl, '/api/caixinhas?viewMode=shared', { token: userB.token });
      assert.strictEqual(cxRes.status, 200);
      assert.strictEqual(cxRes.body.caixinhas.length, 1);
      assert.strictEqual(cxRes.body.caixinhas[0].id, cxSharedAB.id);

      const sumRes = await httpReq(baseUrl, '/api/summary?month=2026-11&viewMode=shared', { token: userB.token });
      assert.strictEqual(sumRes.status, 200);
      assert.strictEqual(sumRes.body.coupleBalance.totalSharedExpenseCents, 30000);
    });

    // -------------------------------------------------------------
    // CENÁRIO 3: Parceiro B tentando acessar registros pessoais de A
    // -------------------------------------------------------------
    await runCase('Cenário 3: Parceiro B NÃO acessa registros pessoais (transações, caixinhas, contas, categorias, regras, orçamentos) de A', async () => {
      const txMe = await httpReq(baseUrl, '/api/transactions?month=2026-11&viewMode=me', { token: userB.token });
      const txShared = await httpReq(baseUrl, '/api/transactions?month=2026-11&viewMode=shared', { token: userB.token });
      assert.ok(!txMe.body.transactions.some((t: any) => t.id === txPersonalA.id));
      assert.ok(!txShared.body.transactions.some((t: any) => t.id === txPersonalA.id));

      const cxMe = await httpReq(baseUrl, '/api/caixinhas?viewMode=me', { token: userB.token });
      const cxShared = await httpReq(baseUrl, '/api/caixinhas?viewMode=shared', { token: userB.token });
      assert.ok(!cxMe.body.caixinhas.some((c: any) => c.id === cxPersonalA.id));
      assert.ok(!cxShared.body.caixinhas.some((c: any) => c.id === cxPersonalA.id));

      // Orçamentos de A não vazam em viewMode=shared nem viewMode=me
      const bdgMe = await httpReq(baseUrl, '/api/budgets?month=2026-11&viewMode=me', { token: userB.token });
      const bdgShared = await httpReq(baseUrl, '/api/budgets?month=2026-11&viewMode=shared', { token: userB.token });
      assert.strictEqual(bdgMe.body.budgets.length, 0);
      assert.strictEqual(bdgShared.body.budgets.length, 0);

      // Contas, categorias e regras de A não aparecem para B
      const accBList = (await httpReq(baseUrl, '/api/accounts', { token: userB.token })).body.accounts;
      assert.ok(!accBList.some((a: any) => a.id === accA.id));

      const catBList = (await httpReq(baseUrl, '/api/categories', { token: userB.token })).body.categories;
      assert.ok(!catBList.some((c: any) => c.id === customCatAId));

      const rulesB = (await httpReq(baseUrl, '/api/categories/rules', { token: userB.token })).body.rules;
      assert.ok(!rulesB.some((r: any) => r.keyword === 'loja secreta a'));
    });

    // -------------------------------------------------------------
    // CENÁRIO 4: Terceiro C tentando acessar registros pessoais de A
    // -------------------------------------------------------------
    await runCase('Cenário 4: Terceiro C NÃO acessa dados pessoais de A', async () => {
      const txC = await httpReq(baseUrl, '/api/transactions?month=2026-11&viewMode=me', { token: userC.token });
      assert.ok(!txC.body.transactions.some((t: any) => t.id === txPersonalA.id));

      const cxC = await httpReq(baseUrl, '/api/caixinhas?viewMode=me', { token: userC.token });
      assert.ok(!cxC.body.caixinhas.some((c: any) => c.id === cxPersonalA.id));

      const sumC = await httpReq(baseUrl, '/api/summary?month=2026-11&viewMode=me', { token: userC.token });
      assert.strictEqual(sumC.body.summary.totalExpensePaidCents, 0);
      assert.strictEqual(sumC.body.summary.caixinhasTotalCents, 0);
    });

    // -------------------------------------------------------------
    // CENÁRIO 5: Terceiro C tentando acessar registros compartilhados de A e B
    // -------------------------------------------------------------
    await runCase('Cenário 5: Terceiro C NÃO acessa registros compartilhados do casal AB', async () => {
      const txCShared = await httpReq(baseUrl, '/api/transactions?month=2026-11&viewMode=shared', { token: userC.token });
      assert.ok(!txCShared.body.transactions.some((t: any) => t.id === txSharedAB.id));

      const cxCShared = await httpReq(baseUrl, '/api/caixinhas?viewMode=shared', { token: userC.token });
      assert.ok(!cxCShared.body.caixinhas.some((c: any) => c.id === cxSharedAB.id));

      const sumCShared = await httpReq(baseUrl, '/api/summary?month=2026-11&viewMode=shared', { token: userC.token });
      assert.strictEqual(sumCShared.body.coupleBalance.totalSharedExpenseCents, 0);
    });

    // -------------------------------------------------------------
    // CENÁRIO 6: Uso de IDs de terceiros (contas, categorias, paidByUserId)
    // -------------------------------------------------------------
    await runCase('Cenário 6: Bloqueia referências a contas, categorias e pagadores de terceiros em todos os endpoints', async () => {
      // 6a. POST /transactions com accountId de A usando token de C
      const r1 = await httpReq(baseUrl, '/api/transactions', {
        method: 'POST',
        token: userC.token,
        body: {
          description: 'Uso indevido conta A',
          amountCents: 1000,
          type: 'expense',
          categoryId: catExpC.id,
          accountId: accA.id,
          dueDate: '2026-11-10',
        },
      });
      assert.strictEqual(r1.status, 403);

      // 6b. POST /transactions com categoryId de A usando token de B
      const r2 = await httpReq(baseUrl, '/api/transactions', {
        method: 'POST',
        token: userB.token,
        body: {
          description: 'Uso indevido cat A',
          amountCents: 1000,
          type: 'expense',
          categoryId: customCatAId,
          accountId: accB.id,
          dueDate: '2026-11-10',
        },
      });
      assert.strictEqual(r2.status, 403);

      // 6c. POST /transactions com targetAccountId de A usando token de C
      const r3 = await httpReq(baseUrl, '/api/transactions', {
        method: 'POST',
        token: userC.token,
        body: {
          description: 'Transferência alvo A',
          amountCents: 1000,
          type: 'transfer',
          categoryId: '',
          accountId: accC.id,
          targetAccountId: accA.id,
          dueDate: '2026-11-10',
        },
      });
      assert.strictEqual(r3.status, 403);

      // 6d. POST /transactions com paidByUserId de terceiro (C) no espaço AB
      const r4 = await httpReq(baseUrl, '/api/transactions', {
        method: 'POST',
        token: userA.token,
        body: {
          description: 'Pagador terceiro',
          amountCents: 1000,
          type: 'expense',
          categoryId: catExpA.id,
          accountId: accA.id,
          dueDate: '2026-11-10',
          visibility: 'shared',
          paidByUserId: userC.user.id,
        },
      });
      assert.strictEqual(r4.status, 403);

      // 6e. POST /transactions/installments com accountId/categoryId de terceiro
      const r5 = await httpReq(baseUrl, '/api/transactions/installments', {
        method: 'POST',
        token: userC.token,
        body: {
          description: 'Parcelamento conta A',
          amountCents: 2000,
          totalInstallments: 2,
          type: 'expense',
          categoryId: catExpA.id,
          accountId: accA.id,
          dueDate: '2026-11-10',
        },
      });
      assert.strictEqual(r5.status, 403);

      // 6f. POST /budgets com categoryId de A usando token de C (e token de B)
      const r6 = await httpReq(baseUrl, '/api/budgets', {
        method: 'POST',
        token: userC.token,
        body: { month: '2026-11', categoryId: customCatAId, plannedAmountCents: 50000 },
      });
      assert.strictEqual(r6.status, 403);

      const r6b = await httpReq(baseUrl, '/api/budgets', {
        method: 'POST',
        token: userB.token,
        body: { month: '2026-11', categoryId: customCatAId, plannedAmountCents: 50000 },
      });
      assert.strictEqual(r6b.status, 403);

      // 6g. POST /categories/rules com categoryId de A usando token de C
      const r7 = await httpReq(baseUrl, '/api/categories/rules', {
        method: 'POST',
        token: userC.token,
        body: { keyword: 'regra roubada', categoryId: customCatAId },
      });
      assert.strictEqual(r7.status, 403);

      // 6h. POST /caixinhas/:id/action com accountId de A usando token de B na caixinha compartilhada AB
      const r8 = await httpReq(baseUrl, `/api/caixinhas/${cxSharedAB.id}/action`, {
        method: 'POST',
        token: userB.token,
        body: { action: 'deposit', amountCents: 5000, accountId: accA.id },
      });
      assert.strictEqual(r8.status, 403);

      // 6i. POST /assistant/confirm-draft com accountId/categoryId de A usando token de C
      const r9 = await httpReq(baseUrl, '/api/assistant/confirm-draft', {
        method: 'POST',
        token: userC.token,
        body: {
          draft: {
            description: 'Rascunho forjado',
            amountCents: 2500,
            type: 'expense',
            accountId: accA.id,
            categoryId: catExpC.id,
            dueDate: '2026-11-10',
            status: 'paid',
            visibility: 'personal',
          },
        },
      });
      assert.strictEqual(r9.status, 403);

      const r10 = await httpReq(baseUrl, '/api/assistant/confirm-draft', {
        method: 'POST',
        token: userC.token,
        body: {
          draft: {
            description: 'Rascunho categoria A',
            amountCents: 2500,
            type: 'expense',
            accountId: accC.id,
            categoryId: customCatAId,
            dueDate: '2026-11-10',
            status: 'paid',
            visibility: 'personal',
          },
        },
      });
      assert.strictEqual(r10.status, 403);

      // 6j. POST /assistant/confirm-batch rejeita referências explícitas de terceiro sem gravar
      const beforeBatch = db.getTransactions(userC.user.id, '2026-11', null, 'me').length;
      const batchRes = await httpReq(baseUrl, '/api/assistant/confirm-batch', {
        method: 'POST',
        token: userC.token,
        body: {
          accountId: accA.id,
          defaultStatus: 'realized',
          viewMode: 'me',
          items: [
            {
              date: '2026-11-18',
              cleanMerchant: 'Mercado Isolado C',
              amountCents: 7500,
              type: 'expense',
              categoryId: customCatAId,
            },
          ],
        },
      });
      assert.strictEqual(batchRes.status, 403);
      assert.strictEqual(db.getTransactions(userC.user.id, '2026-11', null, 'me').length, beforeBatch);
    });

    // -------------------------------------------------------------
    // CENÁRIO 7: Tentativa de consultar/criar dados em outro espaço ou espaço inativo
    // -------------------------------------------------------------
    await runCase('Cenário 7: Rejeita consultas/criações em espaço alheio, inexistente ou via spaceId forjado', async () => {
      // Usuário E (sem espaço) consultando viewMode=shared recebe vazio
      const txE = await httpReq(baseUrl, `/api/transactions?month=2026-11&viewMode=shared&spaceId=${spaceABId}`, {
        token: userE.token,
      });
      assert.strictEqual(txE.status, 200);
      assert.strictEqual(txE.body.transactions.length, 0);

      const cxE = await httpReq(baseUrl, `/api/caixinhas?viewMode=shared&spaceId=${spaceABId}`, {
        token: userE.token,
      });
      assert.strictEqual(cxE.status, 200);
      assert.strictEqual(cxE.body.caixinhas.length, 0);

      // Usuário E tentando criar transação/caixinha/rascunho shared sem espaço recebe 400
      const createSharedTxE = await httpReq(baseUrl, '/api/transactions', {
        method: 'POST',
        token: userE.token,
        body: {
          description: 'Invasão espaço AB',
          amountCents: 1000,
          type: 'expense',
          dueDate: '2026-11-10',
          visibility: 'shared',
          spaceId: spaceABId,
        },
      });
      assert.strictEqual(createSharedTxE.status, 400);

      const createSharedDraftE = await httpReq(baseUrl, '/api/assistant/confirm-draft', {
        method: 'POST',
        token: userE.token,
        body: {
          draft: {
            description: 'Draft shared sem espaço',
            amountCents: 1000,
            type: 'expense',
            dueDate: '2026-11-10',
            status: 'paid',
            visibility: 'shared',
          },
        },
      });
      assert.strictEqual(createSharedDraftE.status, 400);

      // Chat do assistente para usuário E em viewMode=shared não vaza dados de AB e gera rascunho personal
      const chatE = await httpReq(baseUrl, '/api/assistant/chat', {
        method: 'POST',
        token: userE.token,
        body: {
          message: 'gastei 45 reais no mercado hoje',
          selectedMonth: '2026-11',
          viewMode: 'shared',
        },
      });
      assert.strictEqual(chatE.status, 200);
      assert.strictEqual(chatE.body.preparedDraft?.visibility, 'personal');

      // Usuário C (do espaço CD) passando spaceId=spaceABId vê apenas CD (vazio) e nunca AB
      const txCSpoof = await httpReq(baseUrl, `/api/transactions?month=2026-11&viewMode=shared&spaceId=${spaceABId}`, {
        token: userC.token,
      });
      assert.ok(!txCSpoof.body.transactions.some((t: any) => t.spaceId === spaceABId));
      assert.strictEqual(db.getTransactions(userC.user.id, '2026-11', spaceABId, 'shared').length, 0);
      assert.strictEqual(db.getCaixinhas(userC.user.id, spaceABId, 'shared').length, 0);
      assert.strictEqual(spaceCDId !== spaceABId, true);
    });

    // -------------------------------------------------------------
    // CENÁRIO 8: Tentativa de editar ou excluir registros sem autorização
    // -------------------------------------------------------------
    await runCase('Cenário 8: Bloqueia edição e exclusão de registros não autorizados', async () => {
      // C e B não podem editar/excluir/toggle-paid transação pessoal de A
      for (const actorToken of [userB.token, userC.token]) {
        const putPersonal = await httpReq(baseUrl, `/api/transactions/${txPersonalA.id}`, {
          method: 'PUT',
          token: actorToken,
          body: { description: 'Adulterada' },
        });
        assert.strictEqual(putPersonal.status, 404);

        const togglePersonal = await httpReq(baseUrl, `/api/transactions/${txPersonalA.id}/toggle-paid`, {
          method: 'PUT',
          token: actorToken,
        });
        assert.strictEqual(togglePersonal.status, 404);

        const delPersonal = await httpReq(baseUrl, `/api/transactions/${txPersonalA.id}`, {
          method: 'DELETE',
          token: actorToken,
        });
        assert.strictEqual(delPersonal.status, 404);

        const delRecurring = await httpReq(baseUrl, `/api/transactions/${instPersonalA1.id}?deleteFuture=true`, {
          method: 'DELETE',
          token: actorToken,
        });
        assert.strictEqual(delRecurring.status, 404);

        const delAccA = await httpReq(baseUrl, `/api/accounts/${accA.id}`, {
          method: 'DELETE',
          token: actorToken,
        });
        assert.strictEqual(delAccA.status, 404);

        const delCatA = await httpReq(baseUrl, `/api/categories/${customCatAId}`, {
          method: 'DELETE',
          token: actorToken,
        });
        assert.strictEqual(delCatA.status, 404);

        const delCxPersonalA = await httpReq(baseUrl, `/api/caixinhas/${cxPersonalA.id}`, {
          method: 'DELETE',
          token: actorToken,
        });
        assert.strictEqual(delCxPersonalA.status, 404);
      }

      // C não pode editar, aportar ou excluir caixinha/transação compartilhada de AB
      const putSharedC = await httpReq(baseUrl, `/api/transactions/${txSharedAB.id}`, {
        method: 'PUT',
        token: userC.token,
        body: { description: 'C invadiu AB' },
      });
      assert.strictEqual(putSharedC.status, 404);

      const actCxC = await httpReq(baseUrl, `/api/caixinhas/${cxSharedAB.id}/action`, {
        method: 'POST',
        token: userC.token,
        body: { action: 'withdraw', amountCents: 1000 },
      });
      assert.strictEqual(actCxC.status, 404);

      const delCxSharedC = await httpReq(baseUrl, `/api/caixinhas/${cxSharedAB.id}`, {
        method: 'DELETE',
        token: userC.token,
      });
      assert.strictEqual(delCxSharedC.status, 404);
    });

    // -------------------------------------------------------------
    // CENÁRIO 9: Tentativa de obter dados indevidos por listagens, resumo ou assistente
    // -------------------------------------------------------------
    await runCase('Cenário 9: Listagens, resumo e consultas locais do assistente mantêm isolamento total', async () => {
      // Consulta local de saldo por B não soma contas/transações pessoais de A
      const chatBalanceB = await httpReq(baseUrl, '/api/assistant/chat', {
        method: 'POST',
        token: userB.token,
        body: { message: 'quanto tenho na conta?', selectedMonth: '2026-11', viewMode: 'me' },
      });
      assert.strictEqual(chatBalanceB.status, 200);
      assert.ok(!chatBalanceB.body.message.includes('9.000'));
      assert.ok(chatBalanceB.body.message.includes('0,00'));

      // Consulta de saldo por C não vaza saldo ou contas de A
      const chatBalanceC = await httpReq(baseUrl, '/api/assistant/chat', {
        method: 'POST',
        token: userC.token,
        body: { message: 'quanto tenho na conta?', selectedMonth: '2026-11', viewMode: 'me' },
      });
      assert.strictEqual(chatBalanceC.status, 200);
      assert.ok(!chatBalanceC.body.message.includes(accA.name));

      // Resumo de B no modo compartilhado nunca inclui nomes de conta privada de A nas transações
      const txSharedB = await httpReq(baseUrl, '/api/transactions?month=2026-11&viewMode=shared', { token: userB.token });
      const sharedItemB = txSharedB.body.transactions.find((t: any) => t.id === txSharedAB.id);
      assert.ok(sharedItemB);
      assert.strictEqual(sharedItemB.categoryName, 'Geral');

      // Perfil: update de perfil de B nunca altera usuário A nem aceita tipos inválidos
      const invalidProf = await httpReq(baseUrl, '/api/auth/profile', {
        method: 'PUT',
        token: userB.token,
        body: { name: { evil: true } },
      });
      assert.strictEqual(invalidProf.status, 400);
      assert.strictEqual(db.getUserById(userA.user.id)?.name, 'User A');
    });

    // -------------------------------------------------------------
    // CENÁRIO 10: Preservação das operações legítimas entre membros do espaço ativo
    // -------------------------------------------------------------
    await runCase('Cenário 10: Operações legítimas entre A e B (e após desvinculação) funcionam corretamente', async () => {
      // B edita transação compartilhada de AB mantendo referência original ou usando a sua
      const editSharedB = await httpReq(baseUrl, `/api/transactions/${txSharedAB.id}`, {
        method: 'PUT',
        token: userB.token,
        body: { description: 'Supermercado Casal AB (Editado por B)' },
      });
      assert.strictEqual(editSharedB.status, 200);
      assert.strictEqual(editSharedB.body.transaction.description, 'Supermercado Casal AB (Editado por B)');

      // B faz aporte na caixinha compartilhada usando a PRÓPRIA conta accB
      const depositB = await httpReq(baseUrl, `/api/caixinhas/${cxSharedAB.id}/action`, {
        method: 'POST',
        token: userB.token,
        body: { action: 'deposit', amountCents: 10000, accountId: accB.id },
      });
      assert.strictEqual(depositB.status, 200);
      assert.strictEqual(depositB.body.newBalanceCents, 410000);

      // A copia seu próprio orçamento para mês seguinte sem vazar para B
      const copyA = await httpReq(baseUrl, '/api/budgets/copy-previous', {
        method: 'POST',
        token: userA.token,
        body: { currentMonth: '2026-12', previousMonth: '2026-11' },
      });
      assert.strictEqual(copyA.status, 200);
      assert.strictEqual(copyA.body.copiedCount, 1);

      // Após desvincular o espaço AB, B perde acesso aos registros compartilhados criados por A
      const unlinkB = await httpReq(baseUrl, '/api/spaces/unlink', {
        method: 'POST',
        token: userB.token,
      });
      assert.strictEqual(unlinkB.status, 200);

      const editAfterUnlink = await httpReq(baseUrl, `/api/transactions/${txSharedAB.id}`, {
        method: 'PUT',
        token: userB.token,
        body: { description: 'Tentativa pós-desvínculo' },
      });
      assert.strictEqual(editAfterUnlink.status, 404);
    });

    console.log(`\n==================================================`);
    console.log(`RESULTADO FASE 1.3: ${passed}/${total} cenários passaram!`);
    console.log(`==================================================\n`);
  } finally {
    server.close();
    if (hadDbFile && originalDbBytes) {
      fs.writeFileSync(DB_FILE, originalDbBytes);
    } else if (!hadDbFile && fs.existsSync(DB_FILE)) {
      fs.unlinkSync(DB_FILE);
    }
  }
}

runIsolationAndReferenceTests().catch((err) => {
  console.error('❌ Erro fatal nos testes de isolamento:', err);
  process.exit(1);
});
