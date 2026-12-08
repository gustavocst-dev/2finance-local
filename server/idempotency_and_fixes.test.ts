/**
 * Testes Automatizados para Idempotência, Duplicatas, Login Limpo e Isolamento
 */
import assert from 'node:assert';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const testDirectory = mkdtempSync(join(tmpdir(), 'twofinance-test-'));
process.env.TWO_FINANCE_DB_FILE = join(testDirectory, 'database.json');
process.once('exit', () => rmSync(testDirectory, { recursive: true, force: true }));

const { db } = await import('./db.js');
const {
  processAssistantMessage,
  getIdempotentResponse,
  saveIdempotentResponse,
} = await import('./assistantService.js');

async function runTests() {
  console.log('=== INÍCIO DOS TESTES DE IDEMPOTÊNCIA, DUPLICATAS E LOGIN LIMPO ===\n');

  // 1. VERIFICAÇÃO DO LOGIN COM UMA CONTA FICTÍCIA
  console.log('--- 1. Verificação de login com conta fictícia ---');
  const email = 'login.fixture@example.test';
  const username = 'login_fixture';
  db.createUser('Conta de teste', email, 'Senha123.', username);
  const account = db.getUserByUsernameOrEmail(email);
  assert(account, 'Conta fictícia encontrada pelo e-mail');
  assert(account.passwordHash && account.passwordHash.length === 128, 'Hash scrypt íntegro');
  assert(account.salt && account.salt.length === 32, 'Salt criptográfico íntegro');
  assert.equal(account.username, username);

  const byUsername = db.getUserByUsernameOrEmail(username);
  assert.equal(byUsername?.id, account.id, 'Busca por nome de usuário');
  const byCaps = db.getUserByUsernameOrEmail(`  ${email.toUpperCase()}  `);
  assert.equal(byCaps?.id, account.id, 'Busca com espaços e maiúsculas normalizada');

  // 2. IDEMPOTÊNCIA: REENVIAR A MESMA OPERAÇÃO NÃO DUPLICA
  console.log('\n--- 2. Idempotência: Retentativas com a Mesma Chave de Operação ---');
  const testAuth = db.createUser('Teste Idempotência', `idemp_${Date.now()}@test.com`, 'Senha123.', 'idemp_user');
  const testUser = testAuth.user;
  const testRequestId = `req_retry_test_${Date.now()}`;

  // Simula resposta salva no cache de idempotência
  const fakeResponse: any = {
    message: 'Café da manhã registrado com sucesso!',
    actionTaken: 'registered_transaction',
    createdTransaction: {
      id: 'tx_cafeprimeiro',
      description: 'Café com pão de queijo',
      amountCents: 1500,
      dueDate: '2026-11-02',
    },
    status: 'success',
  };
  saveIdempotentResponse(testUser.id, testRequestId, fakeResponse);

  // Consulta idempotente com o mesmo requestId
  const cachedResult = getIdempotentResponse(testUser.id, testRequestId);
  assert(cachedResult !== null, 'Resposta em cache encontrada para o requestId');
  assert(cachedResult?.createdTransaction?.id === 'tx_cafeprimeiro', 'Retornou a transação original');

  // Simula chamada via processAssistantMessage com o mesmo requestId
  const retransmitted = await processAssistantMessage(
    testUser,
    'Gastei 15 reais no cafe com pao de queijo',
    '2026-11',
    '2026-11-02',
    'me',
    [],
    undefined,
    testRequestId
  );
  assert(retransmitted.createdTransaction?.id === 'tx_cafeprimeiro', 'Retentativa com mesmo requestId não executa novamente e devolve cache');

  // 3. DUPLICATAS INTENCIONAIS: DOIS GASTOS IGUAIS COM REQUEST_ID DIFERENTE DEVEM SER PERMITIDOS
  console.log('\n--- 3. Registro Intencional de Gastos Idênticos (2 Cafés no Mesmo Dia) ---');
  // Cria conta financeira para o usuário de teste
  const acc = db.createAccount(testUser.id, {
    name: 'Conta Teste',
    institution: 'Banco',
    type: 'checking',
    initialBalanceCents: 100000,
    color: '#3563FF',
    isDefault: true,
  });
  const cat = db.createCategory(testUser.id, {
    name: 'Alimentação',
    type: 'expense',
    icon: 'Utensils',
    color: '#10B981',
  });

  // Primeiro café intencional de R$ 5,00
  const tx1 = db.createTransaction(testUser.id, {
    description: 'Café',
    amountCents: 500,
    type: 'expense',
    categoryId: cat.id,
    accountId: acc.id,
    dueDate: '2026-11-02',
    paymentDate: '2026-11-02',
    status: 'paid',
    visibility: 'personal',
  });
  assert(tx1 && tx1.id, 'Primeiro café registrado com sucesso');

  // Segundo café intencional de R$ 5,00 no mesmo dia
  const tx2 = db.createTransaction(testUser.id, {
    description: 'Café',
    amountCents: 500,
    type: 'expense',
    categoryId: cat.id,
    accountId: acc.id,
    dueDate: '2026-11-02',
    paymentDate: '2026-11-02',
    status: 'paid',
    visibility: 'personal',
  });
  assert(tx2 && tx2.id, 'Segundo café idêntico registrado com sucesso');
  assert(tx1.id !== tx2.id, 'Dois cafés idênticos possuem IDs únicos distintos no banco');

  const userTxs = db.getTransactions(testUser.id, '2026-11', null, 'me');
  const cafes = userTxs.filter((t) => t.description === 'Café' && t.amountCents === 500);
  assert(cafes.length === 2, 'Exatamente 2 transações de café de R$ 5,00 existem no banco');

  // 4. PRESERVAÇÃO DE RASCUNHO E CADASTRO MANUAL
  console.log('\n--- 4. Preservação de Rascunho e Transição para Cadastro Manual ---');
  // Simula erro de cota ou rede
  const draftAuth = db.createUser('Usuário Draft', `draft_${Date.now()}@test.com`, 'Senha123.', 'draft_user');
  const draftUser = draftAuth.user;
  const resWithError = await processAssistantMessage(
    draftUser,
    'Almoço no self-service 45 reais hoje',
    '2026-11',
    '2026-11-02',
    'me',
    [],
    undefined,
    `req_draft_${Date.now()}`
  );
  assert(resWithError.preservedDraft !== undefined, 'Rascunho preservado retornado na falha/diagnóstico');
  assert(resWithError.preservedDraft.amountCents === 4500, 'Valor extraído corretamente no rascunho: R$ 45,00 (4500 cents)');
  assert(resWithError.preservedDraft.type === 'expense', 'Tipo despesa extraído no rascunho');
  assert(resWithError.preservedDraft.dueDate === '2026-11-02', 'Data de hoje extraída no rascunho');

  // Transição para cadastro manual com o rascunho
  const manualCreated = db.createTransaction(draftUser.id, {
    description: resWithError.preservedDraft.description || resWithError.preservedDraft.rawText || 'Almoço',
    amountCents: resWithError.preservedDraft.amountCents,
    type: resWithError.preservedDraft.type,
    dueDate: resWithError.preservedDraft.dueDate,
    categoryId: cat.id,
    accountId: acc.id,
    status: 'paid',
    visibility: 'personal',
  });
  assert(manualCreated && manualCreated.amountCents === 4500, 'Lançamento manual criado com sucesso a partir do rascunho preservado');

  // 5. ISOLAMENTO DE DADOS ENTRE USUÁRIOS
  console.log('\n--- 5. Isolamento de Dados entre Usuários e Terceiros ---');
  const thirdAuth = db.createUser('Terceiro Sem Vínculo', `third_${Date.now()}@test.com`, 'Senha123.', 'third_user');
  const userOutro = thirdAuth.user;
  const originalDescription = manualCreated.description;
  const unauthorizedUpdate = db.updateTransaction(userOutro.id, manualCreated.id, { description: 'Hacked' });
  assert(unauthorizedUpdate === null, 'Terceiro não pode alterar transação de outro usuário');

  const afterRejectedUpdate = db.getTransactionById(manualCreated.id);
  assert(
    afterRejectedUpdate &&
      afterRejectedUpdate.description === originalDescription &&
      afterRejectedUpdate.amountCents === 4500 &&
      afterRejectedUpdate.userId === draftUser.id,
    'Lançamento existente permanece intacto após tentativa recusada de alteração'
  );

  const unauthorizedDelete = db.deleteTransaction(userOutro.id, manualCreated.id);
  assert(unauthorizedDelete === false, 'Terceiro não pode excluir transação de outro usuário');

  const afterRejectedDelete = db.getTransactionById(manualCreated.id);
  assert(
    afterRejectedDelete && afterRejectedDelete.id === manualCreated.id,
    'Lançamento existente permanece intacto após tentativa recusada de exclusão'
  );

  // Limpeza de testes
  db.deleteTransaction(testUser.id, tx1.id);
  db.deleteTransaction(testUser.id, tx2.id);
  db.deleteTransaction(draftUser.id, manualCreated.id);

  console.log('\n=== TODOS OS TESTES PASSARAM COM SUCESSO! (100% OK) ===');
}

runTests().catch((e) => {
  console.error('FALHA NOS TESTES:', e);
  process.exit(1);
});
