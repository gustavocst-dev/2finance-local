/**
 * Testes Abrangentes do Assistente Financeiro Híbrido (100% Determinístico sem API externa)
 */
import assert from 'node:assert';
import { db, UserEntity } from './db.js';
import {
  processLocalFinancialMessage,
  extractAmountCents,
  extractDate,
  extractCleanDescription,
  resolveCategory,
  getConversationState,
  resetConversationState,
} from './localFinancialInterpreter.js';
import { processAssistantMessage, getIdempotentResponse, saveIdempotentResponse } from './assistantService.js';

async function runHybridTests() {
  console.log('=== INICIANDO TESTES DO ASSISTENTE FINANCEIRO HÍBRIDO ===\n');

  // Cria usuário isolado para os testes
  const testEmail = `hybrid_user_${Date.now()}@test.com`;
  const { user } = db.createUser('Usuário Híbrido', testEmail, 'SenhaSegura123.', 'hybrid_user');
  const todayStr = '2026-11-02';
  const selectedMonth = '2026-11';

  assert.strictEqual(processLocalFinancialMessage(user, 'Quanto entrou no mês?', selectedMonth, todayStr, 'me').actionTaken, 'none');
  const priorIncome = processLocalFinancialMessage(user, 'E no mês passado?', selectedMonth, todayStr, 'me');
  assert.match(priorIncome.message, /2026-10.*recebeu/);
  const earlierIncome = processLocalFinancialMessage(user, 'E no anterior?', selectedMonth, todayStr, 'me');
  assert.match(earlierIncome.message, /2026-09.*recebeu/);

  // Garante conta e categorias padrão
  const accounts = db.getAccounts(user.id);
  const categories = db.getCategories(user.id);
  const defaultAcc = accounts[0];
  const catAlimentacao = categories.find((c) => c.name.toLowerCase().includes('aliment')) || categories[0];
  const catMoradia = categories.find((c) => c.name.toLowerCase().includes('moradia')) || categories[1];

  // -------------------------------------------------------------
  // TESTE 1: EXTRAÇÃO DE VALORES BRASILEIROS E DISTINÇÃO DE DATAS/PARCELAS
  // -------------------------------------------------------------
  console.log('--- 1. Extração de Valores e Formatos Monetários Brasileiros ---');
  assert.strictEqual(extractAmountCents('gastei 45 no almoço'), 4500, 'Extraiu 45 -> 4500 cents');
  assert.strictEqual(extractAmountCents('gastei 45,90 no mercado'), 4590, 'Extraiu 45,90 -> 4590 cents');
  assert.strictEqual(extractAmountCents('R$ 1.200,50 de comissão'), 120050, 'Extraiu R$ 1.200,50 -> 120050 cents');
  assert.strictEqual(extractAmountCents('1200 reais de aluguel'), 120000, 'Extraiu 1200 reais -> 120000 cents');
  assert.strictEqual(extractAmountCents('559 reais no rodízio'), 55900, 'Extraiu 559 reais -> 55900 cents');
  assert.strictEqual(extractAmountCents('dia 15 vou pagar 150 de luz'), 15000, 'Diferenciou "dia 15" de "150 de luz"');
  assert.strictEqual(extractAmountCents('comprei tênis em 3x de 100 reais'), 10000, 'Diferenciou "3x" de "100 reais"');
  console.log('✅ Formatos monetários e separação de datas/parcelas validados.');

  // -------------------------------------------------------------
  // TESTE 2: DATAS E STATUS (SÃO PAULO)
  // -------------------------------------------------------------
  console.log('\n--- 2. Datas e Status (Realizado vs Pendente) ---');
  // Ontem -> status paid
  const dateOntem = extractDate('gastei 559 no rodízio do mocellin ontem', todayStr, selectedMonth);
  assert.strictEqual(dateOntem.dueDate, '2026-11-01', 'Data de ontem calculada como 2026-11-01');
  assert.strictEqual(dateOntem.isFuture, false, 'Ontem não é futuro');

  // Amanhã -> status pending
  const dateAmanha = extractDate('vou pagar 150 de luz amanhã', todayStr, selectedMonth);
  assert.strictEqual(dateAmanha.dueDate, '2026-11-03', 'Data de amanhã calculada como 2026-11-03');
  assert.strictEqual(dateAmanha.isFuture, true, 'Amanhã é futuro');
  console.log('✅ Datas relativas e identificação temporal validadas.');

  // -------------------------------------------------------------
  // TESTE 3: REGISTRO DE DESPESA PAGA COM DATA DE ONTEM
  // "gastei 559 no rodízio do mocellin ontem"
  // -------------------------------------------------------------
  console.log('\n--- 3. Despesa com Estabelecimento e Data Passada ---');
  const res1 = processLocalFinancialMessage(
    user,
    'gastei 559 no rodízio do mocellin ontem',
    selectedMonth,
    todayStr,
    'me'
  );
  assert.strictEqual(res1.handledLocally, true, 'Processado 100% localmente sem IA');
  assert.strictEqual(res1.status, 'needs_confirmation', 'Apresentou rascunho para confirmação');
  assert(res1.preparedDraft !== undefined, 'Rascunho preparado presente');
  assert.strictEqual(res1.preparedDraft?.amountCents, 55900, 'Valor de R$ 559,00');
  assert.strictEqual(res1.preparedDraft?.type, 'expense', 'Tipo despesa');
  assert.strictEqual(res1.preparedDraft?.dueDate, '2026-11-01', 'Data de ontem (2026-11-01)');
  assert.strictEqual(res1.preparedDraft?.status, 'paid', 'Status realizado/pago');
  assert(res1.preparedDraft?.categoryName?.toLowerCase().includes('aliment'), 'Categoria Alimentação identificada pelo rodízio');
  console.log('✅ "gastei 559 no rodízio do mocellin ontem" gerou cartão de confirmação correto.');

  // Confirma o lançamento via mensagem "confirmar"
  const res1Confirm = processLocalFinancialMessage(user, 'confirmar', selectedMonth, todayStr, 'me');
  assert.strictEqual(res1Confirm.handledLocally, true, 'Confirmação processada localmente');
  assert.strictEqual(res1Confirm.actionTaken, 'registered_transaction', 'Transação gravada');
  assert(res1Confirm.createdTransaction?.id, 'Transação criada com ID oficial no banco');
  console.log('✅ Lançamento confirmado e registrado com sucesso no banco.');

  // -------------------------------------------------------------
  // TESTE 4: REGISTRO DE RECEITA RECEBIDA HOJE
  // "recebi 700 hoje"
  // -------------------------------------------------------------
  console.log('\n--- 4. Receita Recebida Hoje ---');
  const res2 = processLocalFinancialMessage(user, 'recebi 700 hoje', selectedMonth, todayStr, 'me');
  assert.strictEqual(res2.handledLocally, true, 'Processado localmente');
  assert.strictEqual(res2.preparedDraft?.amountCents, 70000, 'Valor R$ 700,00');
  assert.strictEqual(res2.preparedDraft?.type, 'income', 'Tipo receita');
  assert.strictEqual(res2.preparedDraft?.dueDate, '2026-11-02', 'Data de hoje');
  assert.strictEqual(res2.preparedDraft?.status, 'received', 'Status recebido');

  // Confirmação
  const res2Confirm = processLocalFinancialMessage(user, 'sim', selectedMonth, todayStr, 'me');
  assert.strictEqual(res2Confirm.actionTaken, 'registered_transaction', 'Receita registrada no banco');
  console.log('✅ "recebi 700 hoje" validado e gravado.');

  // -------------------------------------------------------------
  // TESTE 5: DESPESA FUTURA PENDENTE
  // "vou pagar 150 de luz amanhã"
  // -------------------------------------------------------------
  console.log('\n--- 5. Despesa Futura Pendente ---');
  const res3 = processLocalFinancialMessage(user, 'vou pagar 150 de luz amanhã', selectedMonth, todayStr, 'me');
  assert.strictEqual(res3.handledLocally, true, 'Processado localmente');
  assert.strictEqual(res3.preparedDraft?.amountCents, 15000, 'Valor R$ 150,00');
  assert.strictEqual(res3.preparedDraft?.type, 'expense', 'Tipo despesa');
  assert.strictEqual(res3.preparedDraft?.status, 'pending', 'Status pendente para amanhã');
  assert.strictEqual(res3.preparedDraft?.dueDate, '2026-11-03', 'Data de amanhã');
  assert(res3.preparedDraft?.categoryName?.toLowerCase().includes('moradia'), 'Categoria Moradia identificada pela conta de luz');

  // Confirmação
  const res3Confirm = processLocalFinancialMessage(user, 'pode salvar', selectedMonth, todayStr, 'me');
  assert.strictEqual(res3Confirm.actionTaken, 'registered_transaction', 'Despesa pendente gravada');
  console.log('✅ "vou pagar 150 de luz amanhã" gravado como pendente.');

  // -------------------------------------------------------------
  // TESTE 6: PREENCHIMENTO DE INFORMAÇÕES FALTANTES EM CONVERSA
  // Usuário: "gastei no mercado ontem" -> Pergunta valor -> Usuário: "85,90"
  // -------------------------------------------------------------
  console.log('\n--- 6. Conversa com Informação Faltante e Preenchimento Subsequente ---');
  resetConversationState(user.id, 'me');

  const resMissing = processLocalFinancialMessage(user, 'gastei no mercado ontem', selectedMonth, todayStr, 'me');
  assert.strictEqual(resMissing.handledLocally, true, 'Processado localmente');
  assert.strictEqual(resMissing.status, 'clarification', 'Solicitou esclarecimento');
  assert(resMissing.message.includes('Qual foi o valor'), 'Mensagem perguntou o valor faltante');

  // Resposta com apenas o valor "85,90"
  const resFilled = processLocalFinancialMessage(user, '85,90', selectedMonth, todayStr, 'me');
  assert.strictEqual(resFilled.handledLocally, true, 'Processado localmente');
  assert.strictEqual(resFilled.status, 'needs_confirmation', 'Rascunho completado pronto para confirmação');
  assert.strictEqual(resFilled.preparedDraft?.amountCents, 8590, 'Valor R$ 85,90 preenchido');
  assert.strictEqual(resFilled.preparedDraft?.dueDate, '2026-11-01', 'Data de ontem preservada');
  assert(resFilled.preparedDraft?.description.toLowerCase().includes('mercado'), 'Descrição Mercado preservada');
  console.log('✅ Conversação em múltiplos turnos completou o rascunho com sucesso.');

  // -------------------------------------------------------------
  // TESTE 7: CORREÇÃO DE RASCUNHO EM ANDAMENTO
  // "na verdade foram 90"
  // -------------------------------------------------------------
  console.log('\n--- 7. Correção de Rascunho em Andamento ---');
  const resCorrection = processLocalFinancialMessage(user, 'na verdade foram 90', selectedMonth, todayStr, 'me');
  assert.strictEqual(resCorrection.handledLocally, true, 'Processado localmente');
  assert.strictEqual(resCorrection.preparedDraft?.amountCents, 9000, 'Valor corrigido para R$ 90,00');
  console.log('✅ Rascunho corrigido para R$ 90,00.');

  // -------------------------------------------------------------
  // TESTE 8: CANCELAMENTO DO RASCUNHO
  // "cancela"
  // -------------------------------------------------------------
  console.log('\n--- 8. Cancelamento de Rascunho ---');
  const resCancel = processLocalFinancialMessage(user, 'cancela', selectedMonth, todayStr, 'me');
  assert.strictEqual(resCancel.handledLocally, true, 'Cancelamento processado localmente');
  assert(resCancel.message.includes('cancelado'), 'Mensagem confirma cancelamento');

  const convState = getConversationState(user.id, 'me');
  assert.strictEqual(convState.activeDraft, null, 'Rascunho ativo foi limpo do estado');
  console.log('✅ Rascunho cancelado com sucesso.');

  // -------------------------------------------------------------
  // TESTE 9: CONSULTAS FINANCEIRAS DIRETAS (SEM IA)
  // -------------------------------------------------------------
  console.log('\n--- 9. Consultas Financeiras sem IA ---');
  // Saldo
  const querySaldo = processLocalFinancialMessage(user, 'quanto tenho na conta?', selectedMonth, todayStr, 'me');
  assert.strictEqual(querySaldo.handledLocally, true, 'Consulta de saldo resolvida por código');
  assert(querySaldo.message.includes('R$'), 'Saldo exibido em reais');

  // Despesas
  const queryGastos = processLocalFinancialMessage(user, 'quanto gastei este mês?', selectedMonth, todayStr, 'me');
  assert.strictEqual(queryGastos.handledLocally, true, 'Consulta de despesas resolvida por código');
  assert(queryGastos.message.includes('R$ 559,00'), 'Despesa de R$ 559,00 do Mocellin contabilizada');
  assert(queryGastos.message.includes('R$ 150,00'), 'Conta pendente de R$ 150,00 informada');

  // Receitas
  const queryReceitas = processLocalFinancialMessage(user, 'quanto recebi este mês?', selectedMonth, todayStr, 'me');
  assert.strictEqual(queryReceitas.handledLocally, true, 'Consulta de receitas resolvida por código');
  assert(queryReceitas.message.includes('R$ 700,00'), 'Receita de R$ 700,00 contabilizada');

  // Contas a pagar
  const queryContas = processLocalFinancialMessage(user, 'quais contas tenho para pagar?', selectedMonth, todayStr, 'me');
  assert.strictEqual(queryContas.handledLocally, true, 'Consulta de pendências resolvida por código');
  assert(queryContas.message.includes('Luz') || queryContas.message.includes('R$ 150,00'), 'Conta de luz listada');

  // Gastos por categoria
  const queryCat = processLocalFinancialMessage(user, 'quanto gastei com alimentação este mês?', selectedMonth, todayStr, 'me');
  assert.strictEqual(queryCat.handledLocally, true, 'Consulta de categoria resolvida por código');
  assert(queryCat.message.includes('Alimentação'), 'Categoria Alimentação identificada');
  assert(queryCat.message.includes('R$ 559,00'), 'Total de R$ 559,00 na categoria Alimentação');

  // Continuação de período: "e no mês passado?"
  const queryPrev = processLocalFinancialMessage(user, 'e no mês passado?', selectedMonth, todayStr, 'me');
  assert.strictEqual(queryPrev.handledLocally, true, 'Continuação de período resolvida por código');
  assert(queryPrev.message.includes('2026-10') || queryPrev.message.includes('anterior'), 'Pesquisou mês anterior baseado no contexto');
  console.log('✅ Todas as consultas financeiras funcionaram sem IA.');

  // -------------------------------------------------------------
  // TESTE 10: IDEMPOTÊNCIA E GASTOS IDÊNTICOS INTENCIONAIS
  // -------------------------------------------------------------
  console.log('\n--- 10. Idempotência e Gastos Idênticos ---');
  const reqId1 = `req_idemp_${Date.now()}`;

  // Primeira chamada via processAssistantMessage
  const chat1 = await processAssistantMessage(user, 'gastei 20 no uber hoje', selectedMonth, todayStr, 'me', [], undefined, reqId1);
  assert.strictEqual(chat1.status, 'needs_confirmation', 'Preparou rascunho de Uber');

  // Reenvio com o MESMO requestId (simulando timeout de rede)
  const chat1Retry = await processAssistantMessage(user, 'gastei 20 no uber hoje', selectedMonth, todayStr, 'me', [], undefined, reqId1);
  assert.strictEqual(chat1Retry.message, chat1.message, 'Reenvio com mesmo requestId retornou cache idempotente');

  // Registro de DOIS gastos iguais com requestIds distintos
  const txCafe1 = db.createTransaction(user.id, {
    description: 'Café',
    amountCents: 500,
    type: 'expense',
    categoryId: catAlimentacao.id,
    accountId: defaultAcc.id,
    dueDate: todayStr,
    status: 'paid',
    visibility: 'personal',
  });
  const txCafe2 = db.createTransaction(user.id, {
    description: 'Café',
    amountCents: 500,
    type: 'expense',
    categoryId: catAlimentacao.id,
    accountId: defaultAcc.id,
    dueDate: todayStr,
    status: 'paid',
    visibility: 'personal',
  });
  assert(txCafe1.id !== txCafe2.id, 'Dois cafés iguais geraram IDs distintos no banco');
  console.log('✅ Idempotência e múltiplos gastos idênticos validados.');

  // -------------------------------------------------------------
  // TESTE 11: ISOLAMENTO ENTRE USUÁRIO E ESPAÇO
  // -------------------------------------------------------------
  console.log('\n--- 11. Isolamento entre Espaço Pessoal e Espaço Compartilhado ---');
  // Cria rascunho no espaço pessoal
  processLocalFinancialMessage(user, 'gastei 30 de farmacia hoje', selectedMonth, todayStr, 'me');
  const stateMe = getConversationState(user.id, 'me');
  assert(stateMe.activeDraft !== null, 'Rascunho existe no espaço pessoal');

  // Verifica espaço compartilhado
  const stateShared = getConversationState(user.id, 'shared');
  assert.strictEqual(stateShared.activeDraft, null, 'Espaço compartilhado não vê o rascunho do espaço pessoal');
  console.log('✅ Isolamento estrito de contexto entre pessoal e compartilhado garantido.');

  // -------------------------------------------------------------
  // TESTE 12: RESPOSTA GRACIOSA DE FALLBACK QUANDO NÃO RECONHECIDO E SEM CHAVE GEMINI
  // -------------------------------------------------------------
  console.log('\n--- 12. Fallback Seguro para Mensagens Incompreensíveis ---');
  // Mensagem sem padrão financeiro (ex: "olá tudo bem como você está?")
  const fallbackRes = await processAssistantMessage(
    user,
    'olá tudo bem como você está?',
    selectedMonth,
    todayStr,
    'me',
    [],
    undefined,
    `req_fb_${Date.now()}`
  );
  assert(fallbackRes.message.includes('Gastei') || fallbackRes.message.includes('comprovar') || fallbackRes.message.includes('comandos') || fallbackRes.message.includes('API Gemini') || fallbackRes.message.includes('saldo'), 'Mensagem orienta o usuário com exemplos válidos');
  console.log('✅ Fallback gracioso comprovado.');

  // Limpeza de transações de teste
  db.deleteTransaction(user.id, res1Confirm.createdTransaction.id);
  db.deleteTransaction(user.id, res2Confirm.createdTransaction.id);
  db.deleteTransaction(user.id, res3Confirm.createdTransaction.id);
  db.deleteTransaction(user.id, txCafe1.id);
  db.deleteTransaction(user.id, txCafe2.id);

  console.log('\n=== TODOS OS 12 TESTES DO ASSISTENTE HÍBRIDO PASSARAM COM SUCESSO! (100% OK) ===');
}

runHybridTests().catch((err) => {
  console.error('FALHA NOS TESTES HÍBRIDOS:', err);
  process.exit(1);
});
