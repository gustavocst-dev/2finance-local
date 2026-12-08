import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const testDirectory = mkdtempSync(join(tmpdir(), 'twofinance-test-'));
process.env.TWO_FINANCE_DB_FILE = join(testDirectory, 'database.json');
process.once('exit', () => rmSync(testDirectory, { recursive: true, force: true }));

const { db } = await import('./db.js');
const { extractEvidentFinancialData, classifyGeminiError } = await import('./assistantService.js');

async function runTests() {
  console.log('=== INICIANDO TESTES DE VERIFICAÇÃO DAS CORREÇÕES ===\n');

  let passed = 0;
  let total = 0;

  function assert(condition: boolean, testName: string, detail?: string) {
    total++;
    if (condition) {
      console.log(`✅ [PASS] ${testName}`);
      passed++;
    } else {
      console.error(`❌ [FAIL] ${testName}${detail ? ` - ${detail}` : ''}`);
      process.exitCode = 1;
    }
  }

  // 1. TESTE DE LOGIN E NORMALIZAÇÃO DE UMA CONTA FICTÍCIA
  console.log('--- 1. Login e Normalização de Credenciais ---');
  const email = 'auditor.fixture@example.test';
  const username = 'auditor_fixture';
  db.createUser('Conta de teste', email, 'Senha123.', username);

  const userByExact = db.getUserByUsernameOrEmail(email);
  assert(!!userByExact, 'Conta fictícia encontrada pelo e-mail');

  const userBySpacesAndCaps = db.getUserByUsernameOrEmail(`  ${email.toUpperCase()}  `);
  assert(!!userBySpacesAndCaps && userBySpacesAndCaps.id === userByExact?.id, 'Conta encontrada com espaços e maiúsculas');

  const userByUsername = db.getUserByUsernameOrEmail(username);
  assert(!!userByUsername && userByUsername.id === userByExact?.id, 'Conta encontrada pelo nome de usuário');

  assert(!!userByExact && userByExact.passwordHash?.length === 128, 'Hash scrypt da conta está íntegro no banco');
  assert(!!userByExact && userByExact.salt?.length === 32, 'Salt criptográfico da conta está íntegro no banco');

  // 2. TESTE DE ISOLAMENTO DE DADOS E AUTORIZAÇÃO DE ESPAÇO
  console.log('\n--- 2. Autorização e Isolamento de Dados ---');
  // Cria 3 usuários de teste
  const userA = db.createUser('Auditor A', `audit_a_${Date.now()}@test.com`, 'Senha123.', 'auditor_a');
  const userB = db.createUser('Auditor B', `audit_b_${Date.now()}@test.com`, 'Senha123.', 'auditor_b');
  const userC = db.createUser('Auditor C (Terceiro)', `audit_c_${Date.now()}@test.com`, 'Senha123.', 'auditor_c');

  // A cria espaço compartilhado e B entra pelo código de convite
  const space = db.createSpace(userA.user.id, 'Espaço Casal AB');
  db.joinSpaceByInviteCode(userB.user.id, space.inviteCode);

  // A cria transação compartilhada no espaço AB
  const sharedTx = db.createTransaction(userA.user.id, {
    description: 'Jantar compartilhado',
    amountCents: 15000,
    type: 'expense',
    categoryId: 'cat_test',
    accountId: 'acc_test',
    dueDate: '2026-11-05',
    status: 'paid',
    visibility: 'shared',
    spaceId: space.id,
    paidByUserId: userA.user.id,
  });

  // A cria transação pessoal/privada
  const personalTx = db.createTransaction(userA.user.id, {
    description: 'Compra pessoal de A',
    amountCents: 5000,
    type: 'expense',
    categoryId: 'cat_test',
    accountId: 'acc_test',
    dueDate: '2026-11-05',
    status: 'paid',
    visibility: 'personal',
    paidByUserId: userA.user.id,
  });

  // A cria caixinha compartilhada
  const sharedCx = db.createCaixinha(userA.user.id, {
    name: 'Viagem Casal',
    institution: 'Nubank',
    currentBalanceCents: 200000,
    yieldRule: 'cdi',
    cdiPercentage: 100,
    visibility: 'shared',
    spaceId: space.id,
    lastUpdateDate: '2026-11-01',
  });

  // TESTE 2A: Parceiro B (do mesmo espaço) PODE consultar e atualizar transação e caixinha compartilhada
  const bCanReadShared = db.getTransactions(userB.user.id, '2026-11', space.id, 'shared');
  assert(bCanReadShared.some((t) => t.id === sharedTx.id), 'Parceiro B visualiza transação compartilhada do casal');

  const bCanUpdateShared = db.updateTransaction(userB.user.id, sharedTx.id, { description: 'Jantar casal atualizado por B' });
  assert(!!bCanUpdateShared && bCanUpdateShared.description === 'Jantar casal atualizado por B', 'Parceiro B pode editar transação compartilhada');

  const bCanUpdateCx = db.updateCaixinha(userB.user.id, sharedCx.id, { name: 'Viagem Casal 2027' });
  assert(!!bCanUpdateCx && bCanUpdateCx.name === 'Viagem Casal 2027', 'Parceiro B pode editar caixinha compartilhada');

  // TESTE 2B: Parceiro B NÃO pode ver a transação pessoal de A
  const bPersonalView = db.getTransactions(userB.user.id, '2026-11', space.id, 'me');
  assert(!bPersonalView.some((t) => t.id === personalTx.id), 'Parceiro B não vê transação pessoal de A');

  // TESTE 2C: Terceiro C NÃO PODE consultar, atualizar ou deletar transações ou caixinhas compartilhadas do casal AB
  const cSharedQuery = db.getTransactions(userC.user.id, '2026-11', space.id, 'shared');
  assert(cSharedQuery.length === 0, 'Terceiro C tem consulta compartilhada bloqueada (retorna vazia)');

  const cUpdateSharedTx = db.updateTransaction(userC.user.id, sharedTx.id, { description: 'Ataque de C' });
  assert(cUpdateSharedTx === null, 'Terceiro C é BLOQUEADO ao tentar atualizar transação compartilhada de AB');

  const cDeleteSharedTx = db.deleteTransaction(userC.user.id, sharedTx.id);
  assert(cDeleteSharedTx === false, 'Terceiro C é BLOQUEADO ao tentar deletar transação compartilhada de AB');

  const cUpdateSharedCx = db.updateCaixinha(userC.user.id, sharedCx.id, { name: 'Nome alterado por C' });
  assert(cUpdateSharedCx === null, 'Terceiro C é BLOQUEADO ao tentar atualizar caixinha compartilhada de AB');

  const cDeleteSharedCx = db.deleteCaixinha(userC.user.id, sharedCx.id);
  assert(cDeleteSharedCx === false, 'Terceiro C é BLOQUEADO ao tentar deletar caixinha compartilhada de AB');

  // 3. TESTE DE PARCELAMENTO SEM DRIFT DE DIAS 29/30/31
  console.log('\n--- 3. Cálculo de Parcelas em Meses com Dias 29, 30 e 31 ---');
  const installmentsJan31 = db.createInstallments(
    userA.user.id,
    {
      description: 'Compra parcelada dia 31',
      amountCents: 10000,
      type: 'expense',
      categoryId: 'cat_test',
      accountId: 'acc_test',
      dueDate: '2026-01-31',
      status: 'pending',
      visibility: 'personal',
    },
    4
  );

  assert(installmentsJan31[0].dueDate === '2026-01-31', 'Parcela 1 (Jan/2026): 2026-01-31');
  assert(installmentsJan31[1].dueDate === '2026-02-28', 'Parcela 2 (Fev/2026 não bissexto): 2026-02-28 (sem salto para março)');
  assert(installmentsJan31[2].dueDate === '2026-03-31', 'Parcela 3 (Mar/2026): 2026-03-31 (retorna ao dia 31 original)');
  assert(installmentsJan31[3].dueDate === '2026-04-30', 'Parcela 4 (Abr/2026): 2026-04-30 (clampa para 30 sem avançar para maio)');

  // Teste de ano bissexto (2028 é bissexto)
  const installmentsLeapYear = db.createInstallments(
    userA.user.id,
    {
      description: 'Compra parcelada ano bissexto',
      amountCents: 10000,
      type: 'expense',
      categoryId: 'cat_test',
      accountId: 'acc_test',
      dueDate: '2028-01-31',
      status: 'pending',
      visibility: 'personal',
    },
    2
  );
  assert(installmentsLeapYear[1].dueDate === '2028-02-29', 'Parcela 2 em ano bissexto (Fev/2028): 2028-02-29');

  // 4. TESTE DE EXTRAÇÃO E CLASSIFICAÇÃO DE ERROS DO ASSISTENTE GEMINI
  console.log('\n--- 4. Pré-extração de Rascunho e Classificação de Erros do Gemini ---');
  const draft1 = extractEvidentFinancialData('recebi 700 reais hoje', '2026-11-01', '2026-11');
  assert(draft1.amountCents === 70000, 'Extraiu R$ 700,00 (70000 centavos)');
  assert(draft1.type === 'income', 'Identificou tipo Receita por "recebi"');
  assert(draft1.dueDate === '2026-11-01', 'Identificou data de hoje');

  const draft2 = extractEvidentFinancialData('gastei 45,90 no mercado ontem', '2026-11-02', '2026-11');
  assert(draft2.amountCents === 4590, 'Extraiu R$ 45,90 (4590 centavos)');
  assert(draft2.type === 'expense', 'Identificou tipo Despesa por "gastei"');
  assert(draft2.dueDate === '2026-11-01', 'Identificou data de ontem relativa');

  const errorRpm = classifyGeminiError(new Error('429 RESOURCE_EXHAUSTED: Requests exceeded'), 'recebi 700 reais hoje', '2026-11-01', '2026-11');
  assert(errorRpm.status === 'quota_exhausted', 'Classificou erro de limitação de cota');
  assert(errorRpm.preservedDraft?.amountCents === 70000, 'Preservou rascunho com R$ 700 mesmo com erro de cota');

  const errorDaily = classifyGeminiError(new Error('429 RESOURCE_EXHAUSTED: Per-day quota exhausted'), 'gastei 100 reais', '2026-11-01', '2026-11');
  assert(errorDaily.status === 'daily_quota', 'Classificou erro de cota diária (RPD)');

  const error503 = classifyGeminiError(new Error('503 Service Unavailable: High demand on models'), 'mercado 50 reais', '2026-11-01', '2026-11');
  assert(error503.status === 'api_unavailable', 'Classificou erro de alta demanda (503)');

  // Limpeza dos usuários temporários de teste criados nesta rodada
  db.deleteTransaction(userA.user.id, sharedTx.id);
  db.deleteTransaction(userA.user.id, personalTx.id);
  db.deleteCaixinha(userA.user.id, sharedCx.id);
  for (const t of installmentsJan31) db.deleteTransaction(userA.user.id, t.id);
  for (const t of installmentsLeapYear) db.deleteTransaction(userA.user.id, t.id);

  console.log(`\n==================================================`);
  console.log(`RESULTADO FINAL: ${passed}/${total} testes passaram com sucesso!`);
  console.log(`==================================================\n`);
}

runTests().catch((e) => {
  console.error('Erro na execução dos testes:', e);
  process.exit(1);
});
