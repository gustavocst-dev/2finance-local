/**
 * Testes da Importação Inteligente de Extratos e Faturas no Chat
 */
import assert from 'node:assert';
import express from 'express';
import { AddressInfo } from 'node:net';
import { db } from './db.js';
import { apiRouter } from './routes/api.js';
import { parseStatementWithGemini } from './statementParserService.js';
import { sanitizeStatementText, looksLikeStatementText } from '../src/utils/statementSanitizer.js';

async function runStatementImportTests() {
  console.log('=== INICIANDO TESTES DE IMPORTAÇÃO DE EXTRATO NO CHAT ===\n');

  // -------------------------------------------------------------
  // 1. SANITIZAÇÃO CLIENT-SIDE DE PII
  // -------------------------------------------------------------
  console.log('--- 1. Sanitização Client-Side (PII) ---');
  const rawStatement = [
    'Titular: João da Silva Sauro',
    'CPF: 123.456.789-00',
    'Agência: 1234-5  Conta Corrente: 987654-3',
    '<BANKID>0260',
    '<BRANCHID>0001',
    '<ACCTID>12345678-9',
    '05/11/2026 IFD*MCDONALDS CNPJ 12.345.678/0001-99 -45,90',
    '06/11/2026 PIX ENVIADO joao.silva@banco.com.br (11) 98765-4321 -120,00',
    '07/11/2026 PIX RECEBIDO Chave 550e8400-e29b-41d4-a716-446655440000 +1.500,00',
    '08/11/2026 UBER *TRIP CPF ***.456.789-** -28,50',
  ].join('\n');

  const sanitized = sanitizeStatementText(rawStatement);

  assert.ok(!sanitized.includes('João da Silva Sauro'), 'Remove linha de titular');
  assert.ok(!sanitized.includes('123.456.789-00'), 'Remove CPF completo');
  assert.ok(!sanitized.includes('***.456.789-**'), 'Mascara CPF parcialmente mascarado');
  assert.ok(!sanitized.includes('12.345.678/0001-99'), 'Mascara CNPJ');
  assert.ok(!sanitized.includes('1234-5') && !sanitized.includes('987654-3'), 'Remove agência e conta');
  assert.ok(!sanitized.includes('<BANKID>') && !sanitized.includes('<ACCTID>'), 'Remove tags bancárias OFX');
  assert.ok(!sanitized.includes('joao.silva@banco.com.br'), 'Mascara e-mail');
  assert.ok(!sanitized.includes('98765-4321'), 'Mascara telefone');
  assert.ok(!sanitized.includes('550e8400-e29b-41d4-a716-446655440000'), 'Mascara chave Pix aleatória UUID');

  // Dados financeiros preservados
  assert.ok(sanitized.includes('05/11/2026'), 'Preserva data');
  assert.ok(sanitized.includes('IFD*MCDONALDS'), 'Preserva nome do estabelecimento');
  assert.ok(sanitized.includes('-45,90'), 'Preserva valor da despesa');
  assert.ok(sanitized.includes('+1.500,00'), 'Preserva valor da entrada');
  console.log('✅ PII removida localmente com preservação integral das transações.');

  // -------------------------------------------------------------
  // 2. AUTO-DETECÇÃO DE EXTRATO COLADO NO CHAT
  // -------------------------------------------------------------
  console.log('\n--- 2. Detecção de Extrato Colado ---');
  assert.strictEqual(looksLikeStatementText(rawStatement), true, 'Detecta extrato tabular com múltiplas linhas');
  assert.strictEqual(
    looksLikeStatementText('<OFX><STMTTRN><TRNAMT>-45.90</TRNAMT></STMTTRN></OFX>'),
    true,
    'Detecta conteúdo OFX colado'
  );
  assert.strictEqual(
    looksLikeStatementText('gastei 55 no mercado ontem'),
    false,
    'Não confunde frase única do chat com extrato'
  );
  assert.strictEqual(
    looksLikeStatementText('quanto gastei com alimentação este mês?'),
    false,
    'Não confunde pergunta financeira com extrato'
  );
  console.log('✅ Detecção automática diferenciou extratos de mensagens normais.');

  // -------------------------------------------------------------
  // 3. RESPOSTA HONESTA QUANDO GEMINI ESTÁ SEM CHAVE
  // -------------------------------------------------------------
  console.log('\n--- 3. Serviço Gemini (Ausência de Chave / Sem Dados Falsos) ---');
  const { user: testUser, token } = db.createUser(
    'Stmt Tester',
    `stmt_test_${Date.now()}@test.com`,
    'SenhaForte123!',
    `stmt_${Date.now().toString(36)}`
  );
  const { user: otherUser } = db.createUser(
    'Other Tester',
    `other_stmt_${Date.now()}@test.com`,
    'SenhaForte123!',
    `other_${Date.now().toString(36)}`
  );

  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const noKeyResult = await parseStatementWithGemini(
      testUser,
      sanitized,
      '2026-11',
      '2026-11-23',
      'me',
      'extrato.pdf'
    );
    assert.strictEqual(noKeyResult.success, false, 'Retorna falha quando sem chave');
    assert.strictEqual(noKeyResult.status, 'missing_key', 'Status explícito missing_key');
    assert.strictEqual(noKeyResult.items.length, 0, 'Não fabrica itens falsos sem chave');
    const ofx = await parseStatementWithGemini(testUser, [
      '<OFX><BANKTRANLIST>',
      '<STMTTRN><DTPOSTED>20261105120000[-3:BRT]<TRNAMT>-45.90<NAME>Mercado Exemplo</STMTTRN>',
      '<STMTTRN><DTPOSTED>20261106<TRNAMT>120.05<MEMO>Receita Exemplo</STMTTRN>',
      '</BANKTRANLIST><LEDGERBAL><BALAMT>800.00</LEDGERBAL></OFX>',
    ].join('\n'), '2026-11', '2026-11-23', 'me', 'extrato.ofx');
    assert.strictEqual(ofx.success, true, 'Lê OFX estruturado sem provedor externo');
    assert.deepStrictEqual(ofx.items.map(({ date, type, amountCents }) => [date, type, amountCents]), [
      ['2026-11-05', 'expense', 4590],
      ['2026-11-06', 'income', 12005],
    ]);
    assert.match(ofx.message, /120,05.*entradas.*45,90.*saídas/);
    assert.strictEqual(db.getTransactions(testUser.id).length, 0, 'A prévia não grava dados');
  } finally {
    if (prevKey !== undefined) {
      process.env.GEMINI_API_KEY = prevKey;
    }
  }
  console.log('✅ Serviço retorna status honesto sem simular transações.');

  // -------------------------------------------------------------
  // 4. ENDPOINTS HTTP (/parse-statement e /confirm-batch) + IDEMPOTÊNCIA + ISOLAMENTO
  // -------------------------------------------------------------
  console.log('\n--- 4. Endpoints HTTP, Idempotência e Isolamento ---');
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', apiRouter);

  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    // 4a. Bloqueio sem autenticação
    const unauthRes = await fetch(`${baseUrl}/assistant/confirm-batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [{ amount: 10, cleanMerchant: 'Teste' }] }),
    });
    assert.strictEqual(unauthRes.status, 401, 'Exige autenticação em /confirm-batch');

    const unauthParse = await fetch(`${baseUrl}/assistant/parse-statement`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sanitizedText: '05/11/2026 Teste -10,00' }),
    });
    assert.strictEqual(unauthParse.status, 401, 'Exige autenticação em /parse-statement');

    // 4b. Validação de payload vazio e limite de tamanho
    const emptyParse = await fetch(`${baseUrl}/assistant/parse-statement`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ sanitizedText: 'abc' }),
    });
    assert.strictEqual(emptyParse.status, 400, 'Rejeita texto muito curto/vazio');

    const hugeParse = await fetch(`${baseUrl}/assistant/parse-statement`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ sanitizedText: 'x'.repeat(530 * 1024) }),
    });
    assert.strictEqual(hugeParse.status, 413, 'Rejeita payload acima de 520KB');

    // 4c. Confirmação em lote com conta e categorias válidas + idempotência + isolamento
    const userAccounts = db.getAccounts(testUser.id);
    const userCategories = db.getCategories(testUser.id);
    const otherAccounts = db.getAccounts(otherUser.id);

    const expenseCat = userCategories.find((c) => c.type === 'expense')!;
    const incomeCat = userCategories.find((c) => c.type === 'income')!;

    const batchPayload = {
      requestId: `test_batch_${Date.now()}`,
      accountId: userAccounts[0].id,
      defaultStatus: 'realized',
      viewMode: 'me',
      items: [
        {
          date: '2026-11-05',
          originalDescription: 'IFD*MCDONALDS',
          cleanMerchant: "McDonald's",
          amount: 45.9,
          amountCents: 4590,
          type: 'expense',
          categoryId: expenseCat.id,
        },
        {
          date: '2026-11-07',
          originalDescription: 'PIX RECEBIDO CLIENTE',
          cleanMerchant: 'Pix Recebido',
          amount: 1500,
          amountCents: 150000,
          type: 'income',
          categoryId: incomeCat.id,
        },
      ],
    };

    const foreignAccountResponse = await fetch(`${baseUrl}/assistant/confirm-batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...batchPayload, accountId: otherAccounts[0].id }),
    });
    assert.strictEqual(foreignAccountResponse.status, 403, 'Rejeita conta de terceiro antes de gravar');
    assert.strictEqual(db.getTransactions(testUser.id, '2026-11', null, 'me').length, 0);

    const batchRes1 = await fetch(`${baseUrl}/assistant/confirm-batch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(batchPayload),
    });
    assert.strictEqual(batchRes1.status, 200, 'Confirma lote com sucesso');
    const batchJson1 = await batchRes1.json();
    assert.strictEqual(batchJson1.count, 2, 'Lançou exatamente 2 transações');
    assert.strictEqual(batchJson1.totalIncomeCents, 150000, 'Soma matemática exata das entradas');
    assert.strictEqual(batchJson1.totalExpenseCents, 4590, 'Soma matemática exata das saídas');
    assert.strictEqual(
      batchJson1.transactions[0].accountId,
      userAccounts[0].id,
      'Grava na conta escolhida do próprio usuário autenticado'
    );

    // Reenvio idempotente com o mesmo requestId não pode duplicar
    const batchRes2 = await fetch(`${baseUrl}/assistant/confirm-batch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(batchPayload),
    });
    assert.strictEqual(batchRes2.status, 200, 'Reenvio idempotente retorna 200');

    const storedUserTxs = db.getTransactions(testUser.id, '2026-11', null, 'me');
    assert.strictEqual(storedUserTxs.length, 2, 'Não duplicou transações no reenvio idempotente');

    const storedOtherTxs = db.getTransactions(otherUser.id, '2026-11', null, 'me');
    assert.strictEqual(storedOtherTxs.length, 0, 'Usuário terceiro não recebeu nenhum lançamento');

    console.log('✅ Endpoints protegidos, soma matemática, isolamento e idempotência validados.');
  } finally {
    server.close();
  }

  console.log('\n=== TODOS OS TESTES DE IMPORTAÇÃO DE EXTRATO PASSARAM! ===');
}

runStatementImportTests().catch((err) => {
  console.error('❌ Erro nos testes:', err);
  process.exit(1);
});
