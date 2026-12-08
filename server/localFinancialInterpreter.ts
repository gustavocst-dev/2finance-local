/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { db, isValidDateString, UserEntity, TransactionEntity, CategoryEntity, AccountEntity } from './db.js';

export interface InterpretedDraft {
  description: string;
  amountCents: number;
  type: 'income' | 'expense' | 'transfer';
  dueDate: string;
  categoryId?: string;
  categoryName?: string;
  accountId?: string;
  accountName?: string;
  status: 'paid' | 'received' | 'pending';
  visibility: 'personal' | 'shared';
  spaceId?: string | null;
  isInstallment?: boolean;
  totalInstallments?: number;
  rawText: string;
  correctionId?: string;
  missingField?: 'amount' | 'description' | 'account';
}

export interface ConversationState {
  userId: string;
  spaceKey: string; // 'me' | 'shared'
  activeDraft: InterpretedDraft | null;
  sharedSpaceId: string | null;
  lastQuery?: {
    type: 'category' | 'total_expenses' | 'total_incomes' | 'balance' | 'pending' | 'comparison' | 'forecast';
    categoryId?: string;
    categoryName?: string;
    month: string;
  };
  lastSavedTransactionId?: string;
  updatedAt: number;
}

// Armazenamento em memória do contexto conversacional por usuário e espaço (TTL: 30 minutos)
const conversationSessions = new Map<string, ConversationState>();

export function getSessionKey(userId: string, viewMode: 'me' | 'shared'): string {
  return `${userId}:${viewMode}`;
}

export function getConversationState(userId: string, viewMode: 'me' | 'shared'): ConversationState {
  const key = getSessionKey(userId, viewMode);
  const space = viewMode === 'shared' ? db.getSpaceForUser(userId) : null;
  const sharedSpaceId = space?.status === 'active' ? space.id : null;
  let state = conversationSessions.get(key);
  if (!state || state.sharedSpaceId !== sharedSpaceId || Date.now() - state.updatedAt > 30 * 60 * 1000) {
    state = {
      userId,
      spaceKey: viewMode,
      activeDraft: null,
      sharedSpaceId,
      updatedAt: Date.now(),
    };
    conversationSessions.set(key, state);
  }
  return state;
}

export function updateConversationState(state: ConversationState): void {
  state.updatedAt = Date.now();
  const key = getSessionKey(state.userId, state.spaceKey as 'me' | 'shared');
  conversationSessions.set(key, state);
}

export function clearConversationDraft(userId: string, viewMode: 'me' | 'shared'): void {
  const state = getConversationState(userId, viewMode);
  state.activeDraft = null;
  updateConversationState(state);
}

export function resetConversationState(userId: string, viewMode?: 'me' | 'shared'): void {
  if (viewMode) {
    conversationSessions.delete(getSessionKey(userId, viewMode));
  } else {
    conversationSessions.delete(getSessionKey(userId, 'me'));
    conversationSessions.delete(getSessionKey(userId, 'shared'));
  }
}

/**
 * Obtém a data corrente de referência em São Paulo
 */
export function getSaoPauloDateString(d: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

/**
 * Converte centavos para formato de moeda brasileira (R$ X.XXX,XX)
 */
export function formatBRL(cents: number): string {
  return (cents / 100)
    .toLocaleString('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    })
    .replace(/\u00a0/g, ' ');
}

/**
 * Normaliza texto removendo acentos para matching robusto
 */
export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Extrai valores monetários em centavos com suporte a formatos brasileiros
 * Ex: "45", "45,90", "R$ 1.200,50", "1200 reais", "559 reais", "1.500"
 */
export function extractAmountCents(
  rawText: string,
  options?: { ignoreDays?: number[]; ignoreInstallments?: number[] }
): number | undefined {
  const text = rawText.trim();
  const norm = normalizeText(text);

  // 1. Padrão explícito R$ (ex: "R$ 1.200,50", "R$1200", "R$ 45,90", "R$45")
  const rDollarMatch = text.match(/r\$\s*([\d\.]+(?:,\d{1,2})?)/i);
  if (rDollarMatch?.[1]) {
    const cleanStr = rDollarMatch[1].replace(/\./g, '').replace(',', '.');
    const val = parseFloat(cleanStr);
    if (!isNaN(val) && val > 0) return Math.round(val * 100);
  }

  // 2. Padrão explícito com unidade "reais", "real", "conto", "pila"
  // Ex: "1.200 reais", "45,90 reais", "559 reais", "20 conto"
  const reaisMatch = text.match(/([\d\.]+(?:,\d{1,2})?)\s*(?:reais|real|conto|pila|pratas?)\b/i);
  if (reaisMatch?.[1]) {
    const cleanStr = reaisMatch[1].replace(/\./g, '').replace(',', '.');
    const val = parseFloat(cleanStr);
    if (!isNaN(val) && val > 0) return Math.round(val * 100);
  }

  // 3. Padrão numérico decimal com vírgula (ex: "45,90", "85,50")
  const decimalMatch = text.match(/\b(\d+,\d{1,2})\b/);
  if (decimalMatch?.[1]) {
    const val = parseFloat(decimalMatch[1].replace(',', '.'));
    if (!isNaN(val) && val > 0) return Math.round(val * 100);
  }

  // 4. Extenso básico comum em português
  if (/\bcem\s+(?:reais|conto|pila)?\b/i.test(norm)) return 10000;
  if (/\bduzentos\s+(?:reais|conto|pila)?\b/i.test(norm)) return 20000;
  if (/\btrezentos\s+(?:reais|conto|pila)?\b/i.test(norm)) return 30000;
  if (/\bquatrocentos\s+(?:reais|conto|pila)?\b/i.test(norm)) return 40000;
  if (/\bquinhentos\s+(?:reais|conto|pila)?\b/i.test(norm)) return 50000;
  if (/\bmil\s+(?:reais|conto|pila)?\b/i.test(norm)) return 100000;
  if (/\bcinquenta\s+(?:reais|conto|pila)?\b/i.test(norm)) return 5000;
  if (/\bvinte\s+(?:reais|conto|pila)?\b/i.test(norm)) return 2000;
  if (/\btrinta\s+(?:reais|conto|pila)?\b/i.test(norm)) return 3000;
  if (/\bdez\s+(?:reais|conto|pila)?\b/i.test(norm)) return 1000;
  if (/\bquinze\s+(?:reais|conto|pila)?\b/i.test(norm)) return 1500;

  // 5. Números isolados no texto evitando dias de datas e parcelas
  // Ex: "gastei 559 no rodizio", "recebi 700 hoje", "vou pagar 150 de luz"
  // Não capturar "15" em "dia 15", "3" em "em 3x", ou "2026"
  const tokens = text.split(/\s+/);
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i].replace(/[^\d,\.]/g, '');
    if (!tok) continue;

    // Checa se o token anterior é "dia"
    if (i > 0 && normalizeText(tokens[i - 1]) === 'dia') continue;
    // Checa se o token posterior é "x" ou "vezes" ou "parcelas"
    if (i < tokens.length - 1 && /^(x|vezes|parcelas?)$/i.test(tokens[i + 1])) continue;
    // Checa se é ano (ex: 2024 a 2030)
    if (/^202\d$/.test(tok) && !text.includes('reais')) continue;

    // Limpa pontos de milhar
    const cleanNum = tok.replace(/\./g, '').replace(',', '.');
    const num = parseFloat(cleanNum);
    if (!isNaN(num) && num > 0) {
      // Se tiver casas decimais ou for um valor plausível
      return Math.round(num * 100);
    }
  }

  return undefined;
}

/**
 * Extrai data considerando fuso de São Paulo e termos relativos
 */
export function extractDate(
  rawText: string,
  todayStr: string,
  selectedMonth: string
): { dueDate: string; isFuture: boolean } {
  const norm = normalizeText(rawText);
  const [currY, currM, currD] = todayStr.split('-').map(Number);

  // 1. "ontem"
  if (/\bontem\b/.test(norm)) {
    const d = new Date(Date.UTC(currY, currM - 1, currD - 1));
    return {
      dueDate: d.toISOString().substring(0, 10),
      isFuture: false,
    };
  }

  // 2. "anteontem"
  if (/\banteontem\b/.test(norm)) {
    const d = new Date(Date.UTC(currY, currM - 1, currD - 2));
    return {
      dueDate: d.toISOString().substring(0, 10),
      isFuture: false,
    };
  }

  // 3. "amanha"
  if (/\bamanha\b/.test(norm)) {
    const d = new Date(Date.UTC(currY, currM - 1, currD + 1));
    return {
      dueDate: d.toISOString().substring(0, 10),
      isFuture: true,
    };
  }

  // 4. "depois de amanha"
  if (/\bdepois de amanha\b/.test(norm)) {
    const d = new Date(Date.UTC(currY, currM - 1, currD + 2));
    return {
      dueDate: d.toISOString().substring(0, 10),
      isFuture: true,
    };
  }

  // 5. "dia X" (ex: "dia 15", "dia 05", "dia 25")
  const matchDay = norm.match(/\bdia\s*(\d{1,2})\b/);
  if (matchDay?.[1]) {
    const day = parseInt(matchDay[1], 10);
    const [selY, selM] = selectedMonth.split('-').map(Number);
    const lastDayOfMonth = new Date(selY, selM, 0).getDate();
    const clampedDay = Math.min(Math.max(1, day), lastDayOfMonth);
    const formattedDate = `${selY}-${String(selM).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
    const isFuture = formattedDate > todayStr;
    return { dueDate: formattedDate, isFuture };
  }

  // 6. Data explícita DD/MM ou DD/MM/AAAA
  const matchExplicitDate = rawText.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (matchExplicitDate) {
    const d = parseInt(matchExplicitDate[1], 10);
    const m = parseInt(matchExplicitDate[2], 10);
    let y = matchExplicitDate[3] ? parseInt(matchExplicitDate[3], 10) : currY;
    if (y < 100) y += 2000;
    const formattedDate = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    return { dueDate: formattedDate, isFuture: formattedDate > todayStr };
  }

  // Padrão: "hoje"
  return {
    dueDate: todayStr,
    isFuture: false,
  };
}

/**
 * Extrai parcelamento caso informado (ex: "em 3x", "3 parcelas", "10 vezes")
 */
export function extractInstallments(text: string): { isInstallment: boolean; count?: number } {
  const norm = normalizeText(text);
  const matchX = norm.match(/\b(?:em\s*)?(\d{1,2})\s*x\b/);
  if (matchX?.[1]) {
    const c = parseInt(matchX[1], 10);
    if (c >= 2 && c <= 72) return { isInstallment: true, count: c };
  }

  const matchParcelas = norm.match(/\b(\d{1,2})\s*(?:parcelas?|vezes)\b/);
  if (matchParcelas?.[1]) {
    const c = parseInt(matchParcelas[1], 10);
    if (c >= 2 && c <= 72) return { isInstallment: true, count: c };
  }

  return { isInstallment: false };
}

/**
 * Extrai descrição limpa do lançamento removendo verbos de ação e valores
 */
export function extractCleanDescription(rawText: string, type: 'income' | 'expense'): string {
  const clean = rawText.trim();

  // Remove valores monetários
  let desc = clean
    .replace(/r\$\s*[\d\.]+(?:,\d{1,2})?/gi, ' ')
    .replace(/\b[\d\.]+(?:,\d{1,2})?\s*(?:reais|real|conto|pila|pratas?)\b/gi, ' ')
    .replace(/\b(?:em\s*)?\d{1,2}\s*x\b/gi, ' ')
    .replace(/\b\d{1,2}\s*(?:parcelas?|vezes)\b/gi, ' ');

  // Remove termos temporais e conectivos
  desc = desc.replace(
    /\b(gastei|gasto|paguei|pagar|vou pagar|comprei|compra|recebi|receber|caiu|entrou|ganhei|salario|salário|hoje|ontem|amanha|amanhã|anteontem|dia\s*\d{1,2})\b/gi,
    ' '
  );

  // Remove preposições soltas
  desc = desc.replace(/\b(no|na|nos|nas|em|de|do|da|dos|das|com|para|por)\b/gi, ' ');

  // Remove números soltos que sobraram
  desc = desc.replace(/\b\d+\b/g, ' ');

  // Normaliza espaços
  desc = desc.replace(/\s+/g, ' ').trim();

  if (desc.length >= 2) {
    return desc.charAt(0).toUpperCase() + desc.slice(1);
  }

  return type === 'income' ? 'Receita' : 'Despesa';
}

/**
 * Resolução inteligente de categoria aproveitando regras do usuário e catálogo de estabelecimentos
 */
export function resolveCategory(
  description: string,
  type: 'income' | 'expense',
  userCategories: CategoryEntity[],
  userRules: { keyword: string; categoryId: string }[]
): CategoryEntity {
  const norm = normalizeText(description);

  // 0. Correspondência direta pelo nome exato de uma categoria do usuário
  for (const cat of userCategories) {
    if (cat.type === type) {
      const catNameNorm = normalizeText(cat.name);
      if (catNameNorm.length >= 3) {
        const regex = new RegExp(`\\b${catNameNorm}\\b`, 'i');
        if (regex.test(norm)) return cat;
      }
    }
  }

  // 1. Regras do próprio usuário têm prioridade absoluta
  const matchedRule = userRules.find((r) => norm.includes(normalizeText(r.keyword)));
  if (matchedRule) {
    const found = userCategories.find((c) => c.id === matchedRule.categoryId);
    if (found) return found;
  }

  // 2. Receitas
  if (type === 'income') {
    if (norm.includes('salario') || norm.includes('remunera') || norm.includes('folha') || norm.includes('empresa')) {
      const cat = userCategories.find((c) => c.type === 'income' && normalizeText(c.name).includes('salario'));
      if (cat) return cat;
    }
    if (norm.includes('extra') || norm.includes('freela') || norm.includes('bico') || norm.includes('venda')) {
      const cat = userCategories.find((c) => c.type === 'income' && normalizeText(c.name).includes('extra'));
      if (cat) return cat;
    }
    if (norm.includes('reembolso')) {
      const cat = userCategories.find((c) => c.type === 'income' && normalizeText(c.name).includes('reembolso'));
      if (cat) return cat;
    }
    return userCategories.find((c) => c.type === 'income') || userCategories[0];
  }

  // 3. Despesas por catálogo
  // Alimentação
  if (
    norm.includes('aliment') ||
    norm.includes('comida') ||
    norm.includes('rodizio') ||
    norm.includes('mocellin') ||
    norm.includes('churrascaria') ||
    norm.includes('almoco') ||
    norm.includes('jantar') ||
    norm.includes('lanche') ||
    norm.includes('mcdonald') ||
    norm.includes('burger king') ||
    norm.includes('bobs') ||
    norm.includes('ifood') ||
    norm.includes('pizzaria') ||
    norm.includes('restaurante') ||
    norm.includes('padaria') ||
    norm.includes('cafe') ||
    norm.includes('mercado') ||
    norm.includes('supermercado') ||
    norm.includes('carrefour') ||
    norm.includes('pao de acucar') ||
    norm.includes('assai') ||
    norm.includes('feira')
  ) {
    const cat = userCategories.find((c) => c.type === 'expense' && (normalizeText(c.name).includes('aliment') || normalizeText(c.name).includes('mercado')));
    if (cat) return cat;
  }

  // Moradia (usa fronteiras de palavra para não coincidir 'gas' com 'gastei')
  if (
    /\b(luz|energia|enel|cpfl|agua|sabesp|gas|aluguel|condominio|internet|iptu|moradia|casa)\b/.test(norm)
  ) {
    const cat = userCategories.find((c) => c.type === 'expense' && (normalizeText(c.name).includes('moradia') || normalizeText(c.name).includes('casa')));
    if (cat) return cat;
  }

  // Transporte
  if (
    norm.includes('uber') ||
    norm.includes('99') ||
    norm.includes('taxi') ||
    norm.includes('gasolina') ||
    norm.includes('combustivel') ||
    norm.includes('etanol') ||
    norm.includes('posto') ||
    norm.includes('pedagio') ||
    norm.includes('estacionamento') ||
    norm.includes('metro') ||
    norm.includes('onibus')
  ) {
    const cat = userCategories.find((c) => c.type === 'expense' && normalizeText(c.name).includes('transporte'));
    if (cat) return cat;
  }

  // Saúde
  if (
    norm.includes('farmacia') ||
    norm.includes('drogasil') ||
    norm.includes('raia') ||
    norm.includes('remedio') ||
    norm.includes('medico') ||
    norm.includes('hospital') ||
    norm.includes('dentista') ||
    norm.includes('consulta')
  ) {
    const cat = userCategories.find((c) => c.type === 'expense' && normalizeText(c.name).includes('saude'));
    if (cat) return cat;
  }

  // Lazer
  if (
    norm.includes('cinema') ||
    norm.includes('praia') ||
    norm.includes('viagem') ||
    norm.includes('hotel') ||
    norm.includes('passeio') ||
    norm.includes('show') ||
    norm.includes('bar') ||
    norm.includes('festa') ||
    norm.includes('cerveja')
  ) {
    const cat = userCategories.find((c) => c.type === 'expense' && normalizeText(c.name).includes('lazer'));
    if (cat) return cat;
  }

  // Assinaturas
  if (
    norm.includes('netflix') ||
    norm.includes('spotify') ||
    norm.includes('prime') ||
    norm.includes('disney') ||
    norm.includes('hbo') ||
    norm.includes('streaming') ||
    norm.includes('youtube')
  ) {
    const cat = userCategories.find((c) => c.type === 'expense' && (normalizeText(c.name).includes('assinatura') || normalizeText(c.name).includes('lazer')));
    if (cat) return cat;
  }

  // Educação
  if (
    norm.includes('curso') ||
    norm.includes('faculdade') ||
    norm.includes('livro') ||
    norm.includes('escola')
  ) {
    const cat = userCategories.find((c) => c.type === 'expense' && normalizeText(c.name).includes('educacao'));
    if (cat) return cat;
  }

  // Fallback
  return (
    userCategories.find((c) => c.type === type && normalizeText(c.name).includes('outro')) ||
    userCategories.find((c) => c.type === type) ||
    userCategories[0]
  );
}

/**
 * Seleciona conta financeira (se mencionada na mensagem, ou a padrão do usuário)
 */
export function resolveAccount(
  rawText: string,
  userAccounts: AccountEntity[]
): { account: AccountEntity; isExplicit: boolean } {
  const norm = normalizeText(rawText);

  for (const acc of userAccounts) {
    const nameNorm = normalizeText(acc.name);
    const instNorm = normalizeText(acc.institution || '');
    if (nameNorm && norm.includes(nameNorm)) {
      return { account: acc, isExplicit: true };
    }
    if (instNorm && norm.includes(instNorm)) {
      return { account: acc, isExplicit: true };
    }
  }

  // Procura conta padrão
  const defaultAcc = userAccounts.find((a) => a.isDefault) || userAccounts[0];
  return { account: defaultAcc, isExplicit: false };
}

/**
 * Resultado do processador local sem IA
 */
export interface LocalInterpreterResult {
  handledLocally: boolean;
  message: string;
  actionTaken?: 'registered_transaction' | 'corrected_transaction' | 'prepared_transaction' | 'none' | 'undone';
  status: 'success' | 'clarification' | 'needs_confirmation';
  preparedDraft?: InterpretedDraft;
  createdTransaction?: any;
  suggestedAction?: 'edit' | 'undo' | 'confirm';
  preservedDraft?: any;
}

/**
 * Processador Financeiro Determinístico no Backend (sem consumo de API Gemini)
 */
export function processLocalFinancialMessage(
  user: UserEntity,
  userMessage: string,
  selectedMonth: string,
  todayStr: string,
  viewMode: 'me' | 'shared'
): LocalInterpreterResult {
  const norm = normalizeText(userMessage);
  const state = getConversationState(user.id, viewMode);
  const space = db.getSpaceForUser(user.id);
  const spaceId = space?.status === 'active' ? space.id : null;
  const accounts = db.getAccounts(user.id);
  const categories = db.getCategories(user.id);
  const userRules = db.getCategoryRules(user.id);
  const transactions = db.getTransactions(user.id, selectedMonth, spaceId, viewMode);

  // -------------------------------------------------------------
  // CASO 1: CANCELAMENTO DO RASCUNHO EM ANDAMENTO
  // -------------------------------------------------------------
  if (
    /^(cancela|cancelar|esquece|deixa pra la|deixa para la|nao precisa|desiste)$/.test(norm) ||
    norm.includes('cancelar rascunho') ||
    norm.includes('cancela o rascunho')
  ) {
    if (state.activeDraft) {
      clearConversationDraft(user.id, viewMode);
      return {
        handledLocally: true,
        message: 'Rascunho cancelado. O lançamento não foi salvo.',
        actionTaken: 'none',
        status: 'success',
      };
    } else {
      return {
        handledLocally: true,
        message: 'Não há nenhum rascunho de lançamento em andamento para cancelar.',
        actionTaken: 'none',
        status: 'success',
      };
    }
  }

  // -------------------------------------------------------------
  // CASO 2: CONFIRMAÇÃO DO RASCUNHO EM ANDAMENTO
  // -------------------------------------------------------------
  if (/^(sim|confirmar|confirma|confirmar lancamento|pode confirmar|pode salvar|salvar|salva|pode registrar)$/.test(norm)) {
    if (state.activeDraft && state.activeDraft.amountCents > 0) {
      const draft = state.activeDraft;
      const isShared = draft.visibility === 'shared' && !!spaceId;
      if ((draft.visibility === 'shared' && !isShared) ||
          !Number.isSafeInteger(draft.amountCents) || draft.amountCents > 100_000_000_000 ||
          !isValidDateString(draft.dueDate) ||
          (draft.accountId && !accounts.some(a => a.id === draft.accountId)) ||
          (draft.categoryId && !categories.some(c => c.id === draft.categoryId))) {
        return {
          handledLocally: true,
          message: 'O rascunho precisa ser revisto antes de confirmar.',
          actionTaken: 'none',
          status: 'clarification',
        };
      }
      const created = db.writeAtomically(() => {
        const transaction = db.createTransaction(user.id, {
          description: draft.description,
          amountCents: draft.amountCents,
          type: draft.type,
          categoryId: draft.categoryId || '',
          accountId: draft.accountId || '',
          dueDate: draft.dueDate,
          paymentDate: draft.status === 'paid' || draft.status === 'received' ? draft.dueDate : null,
          status: draft.status,
          visibility: isShared ? 'shared' : 'personal',
          spaceId: isShared ? spaceId : null,
          paidByUserId: user.id,
        });
        if (draft.categoryId) db.saveCategoryRule(user.id, draft.description, draft.categoryId);
        return transaction;
      });

      state.lastSavedTransactionId = created.id;
      state.activeDraft = null;
      updateConversationState(state);

      return {
        handledLocally: true,
        message: `✅ Lançamento registrado com sucesso!\n\n**${created.description}** (${formatBRL(created.amountCents)}) em ${created.dueDate}.`,
        actionTaken: 'registered_transaction',
        status: 'success',
        createdTransaction: {
          ...created,
          categoryName: draft.categoryName,
          accountName: draft.accountName,
        },
        suggestedAction: 'undo',
      };
    }
  }

  // -------------------------------------------------------------
  // CASO 3: CORREÇÃO DO VALOR DO RASCUNHO ("na verdade foram 90", "corrige para 90")
  // -------------------------------------------------------------
  const isCorrection =
    /^(na verdade|corrige|o valor e|foi|era|sao|muda para|altera para)\b/.test(norm) ||
    (state.activeDraft && /^\d+([.,]\d{1,2})?$/.test(userMessage.trim()));

  if (state.activeDraft && isCorrection) {
    const newAmount = extractAmountCents(userMessage);
    if (newAmount) {
      state.activeDraft.amountCents = newAmount;
      updateConversationState(state);

      return {
        handledLocally: true,
        message: `Entendido! Atualizei o valor para **${formatBRL(newAmount)}**. Por favor, confira o lançamento abaixo para confirmar:`,
        actionTaken: 'prepared_transaction',
        status: 'needs_confirmation',
        preparedDraft: state.activeDraft,
        suggestedAction: 'confirm',
      };
    }
  }

  // -------------------------------------------------------------
  // CASO 4: CONTINUAÇÃO DE RASCUNHO QUE ESTAVA ESPERANDO VALOR
  // -------------------------------------------------------------
  if (state.activeDraft && state.activeDraft.missingField === 'amount') {
    const amountFound = extractAmountCents(userMessage);
    if (amountFound) {
      state.activeDraft.amountCents = amountFound;
      state.activeDraft.missingField = undefined;
      updateConversationState(state);

      return {
        handledLocally: true,
        message: `Perfeito! Valor de **${formatBRL(amountFound)}** adicionado. Confira o lançamento abaixo antes de salvar:`,
        actionTaken: 'prepared_transaction',
        status: 'needs_confirmation',
        preparedDraft: state.activeDraft,
        suggestedAction: 'confirm',
      };
    }
  }

  // -------------------------------------------------------------
  // CASO 5: CONSULTA - "e no mês passado?" / "e no anterior?" (continuação de query)
  // -------------------------------------------------------------
  if (/^(e no mes passado|e no mes anterior|e mes passado|e no anterior)\??$/.test(norm)) {
    const [y, m] = (state.lastQuery?.month ?? selectedMonth).split('-').map(Number);
    const prevDate = new Date(Date.UTC(y, m - 2, 1));
    const prevMonth = prevDate.toISOString().substring(0, 7);
    const prevTxs = db.getTransactions(user.id, prevMonth, spaceId, viewMode);

    if (state.lastQuery && state.lastQuery.type === 'category' && state.lastQuery.categoryId) {
      const catId = state.lastQuery.categoryId;
      const catName = state.lastQuery.categoryName || 'Categoria';
      const catTxs = prevTxs.filter((t) => t.categoryId === catId && t.type === 'expense' && t.status === 'paid');
      const total = catTxs.reduce((s, t) => s + t.amountCents, 0);
      state.lastQuery.month = prevMonth;
      updateConversationState(state);

      return {
        handledLocally: true,
        message: `No mês anterior (${prevMonth}), seus gastos com **${catName}** totalizaram **${formatBRL(total)}** (${catTxs.length} lançamento${catTxs.length === 1 ? '' : 's'}).`,
        actionTaken: 'none',
        status: 'success',
      };
    }

    if (state.lastQuery?.type === 'total_incomes') {
      return processLocalFinancialMessage(user, 'quanto recebi no mês', prevMonth, todayStr, viewMode);
    }
    if (state.lastQuery?.type === 'pending') {
      return processLocalFinancialMessage(user, 'contas a pagar', prevMonth, todayStr, viewMode);
    }
    if (state.lastQuery?.type === 'forecast') {
      return processLocalFinancialMessage(user, 'resultado do mês', prevMonth, todayStr, viewMode);
    }
    if (state.lastQuery?.type === 'balance') {
      return {
        handledLocally: true,
        message: `O saldo bancário que mostrei é o atual. Quer comparar **entradas**, **gastos** ou o **resultado do mês anterior** (${prevMonth})?`,
        actionTaken: 'none',
        status: 'clarification',
      };
    }

    // Se a query anterior era de gastos gerais
    const totalPaidPrev = prevTxs
      .filter((t) => t.type === 'expense' && t.status === 'paid')
      .reduce((s, t) => s + t.amountCents, 0);
    state.lastQuery = { type: 'total_expenses', month: prevMonth };
    updateConversationState(state);

    return {
      handledLocally: true,
      message: `No mês anterior (${prevMonth}), você pagou um total de **${formatBRL(totalPaidPrev)}** em despesas.`,
      actionTaken: 'none',
      status: 'success',
    };
  }

  // -------------------------------------------------------------
  // CASO 6: CONSULTAS FINANCEIRAS DIRETAS (SEM IA)
  // -------------------------------------------------------------

  // 6A: Saldo das Contas
  if (
    norm.includes('quanto tenho na conta') ||
    norm.includes('qual o meu saldo') ||
    norm.includes('qual meu saldo') ||
    norm.includes('quanto tenho no banco') ||
    norm.includes('quanto dinheiro tenho na conta') ||
    norm === 'saldo' ||
    norm === 'meu saldo'
  ) {
    const allUserTxs = db.getTransactions(user.id, undefined, spaceId, 'me');
    let totalAll = 0;
    const accountLines: string[] = [];

    for (const acc of accounts) {
      let b = acc.initialBalanceCents;
      const accTxs = allUserTxs.filter(
        (t) => (t.status === 'paid' || t.status === 'received') && (t.accountId === acc.id || t.targetAccountId === acc.id)
      );
      for (const t of accTxs) {
        if (t.type === 'income' && t.accountId === acc.id) b += t.amountCents;
        else if (t.type === 'expense' && t.accountId === acc.id) b -= t.amountCents;
        else if (t.type === 'transfer') {
          if (t.accountId === acc.id) b -= t.amountCents;
          if (t.targetAccountId === acc.id) b += t.amountCents;
        }
      }
      totalAll += b;
      accountLines.push(`• **${acc.name}** (${acc.institution || 'Banco'}): ${formatBRL(b)}`);
    }

    let reply = '';
    if (accounts.length === 1) {
      reply = `Seu saldo atual na conta **${accounts[0].name}** é de **${formatBRL(totalAll)}**.`;
    } else {
      reply = `Você possui **${accounts.length} contas** cadastradas. Saldo total: **${formatBRL(totalAll)}**.\n\n` + accountLines.join('\n');
    }

    state.lastQuery = { type: 'balance', month: selectedMonth };
    updateConversationState(state);

    return {
      handledLocally: true,
      message: reply,
      actionTaken: 'none',
      status: 'success',
    };
  }

  // 6B: Gastos por Categoria (ex: "quanto gastei com alimentação este mês?", "gastos em mercado")
  const isCategoryQuery =
    norm.includes('quanto gastei com') ||
    norm.includes('quanto foi gasto em') ||
    norm.includes('quanto gastei em') ||
    norm.includes('gastos com') ||
    norm.includes('despesas com') ||
    norm.includes('gastos em');

  if (isCategoryQuery) {
    // Tenta encontrar a categoria mencionada
    const matchedCategory = resolveCategory(norm, 'expense', categories, userRules);
    if (matchedCategory) {
      const catTxs = transactions.filter((t) => t.categoryId === matchedCategory.id && t.type === 'expense');
      const paid = catTxs.filter((t) => t.status === 'paid').reduce((s, t) => s + t.amountCents, 0);
      const pending = catTxs.filter((t) => t.status === 'pending').reduce((s, t) => s + t.amountCents, 0);

      state.lastQuery = {
        type: 'category',
        categoryId: matchedCategory.id,
        categoryName: matchedCategory.name,
        month: selectedMonth,
      };
      updateConversationState(state);

      let msg = `Neste mês (${selectedMonth}), seus gastos com **${matchedCategory.name}** totalizam **${formatBRL(paid)}** (${catTxs.length} lançamento${catTxs.length === 1 ? '' : 's'}).`;
      if (pending > 0) {
        msg += ` Há ainda **${formatBRL(pending)}** em contas pendentes dessa categoria.`;
      }
      return {
        handledLocally: true,
        message: msg,
        actionTaken: 'none',
        status: 'success',
      };
    }
  }

  // 6C: Total de Despesas do Mês
  if (
    norm.includes('quanto gastei este mes') ||
    norm.includes('quanto gastei no mes') ||
    norm.includes('total de despesas') ||
    norm.includes('total de gastos') ||
    norm === 'despesas' ||
    norm === 'gastos'
  ) {
    const paid = transactions
      .filter((t) => t.type === 'expense' && t.status === 'paid')
      .reduce((s, t) => s + t.amountCents, 0);
    const pending = transactions
      .filter((t) => t.type === 'expense' && t.status === 'pending')
      .reduce((s, t) => s + t.amountCents, 0);

    state.lastQuery = { type: 'total_expenses', month: selectedMonth };
    updateConversationState(state);

    let msg = `Em ${selectedMonth}, você pagou um total de **${formatBRL(paid)}** em despesas.`;
    if (pending > 0) {
      msg += ` Além disso, há **${formatBRL(pending)}** em contas ainda a pagar.`;
    }
    return {
      handledLocally: true,
      message: msg,
      actionTaken: 'none',
      status: 'success',
    };
  }

  // 6D: Total de Receitas do Mês
  if (
    norm.includes('quanto recebi este mes') ||
    norm.includes('quanto recebi no mes') ||
    norm.includes('total de receitas') ||
    norm.includes('quanto entrou este mes') ||
    norm.includes('quanto entrou nesse mes') ||
    norm.includes('quanto entrou no mes') ||
    norm === 'receitas'
  ) {
    const received = transactions
      .filter((t) => t.type === 'income' && (t.status === 'received' || t.status === 'paid'))
      .reduce((s, t) => s + t.amountCents, 0);

    state.lastQuery = { type: 'total_incomes', month: selectedMonth };
    updateConversationState(state);

    return {
      handledLocally: true,
      message: `Em ${selectedMonth}, você recebeu um total de **${formatBRL(received)}** em receitas.`,
      actionTaken: 'none',
      status: 'success',
    };
  }

  // 6E: Contas a Pagar / Pendentes
  if (
    norm.includes('contas para pagar') ||
    norm.includes('contas a pagar') ||
    norm.includes('o que tenho a pagar') ||
    norm.includes('o que tenho para pagar') ||
    norm.includes('o que ainda falta pagar') ||
    norm.includes('contas pendentes') ||
    norm.includes('quais contas tenho')
  ) {
    const pending = transactions.filter((t) => t.type === 'expense' && t.status === 'pending');
    state.lastQuery = { type: 'pending', month: selectedMonth };
    updateConversationState(state);

    if (pending.length === 0) {
      return {
        handledLocally: true,
        message: `Você não possui nenhuma conta pendente para pagar em ${selectedMonth}. Tudo em dia!`,
        actionTaken: 'none',
        status: 'success',
      };
    }

    const totalPending = pending.reduce((s, t) => s + t.amountCents, 0);
    const lines = pending.slice(0, 5).map((t) => `• **${t.description}**: ${formatBRL(t.amountCents)} (Vence em ${t.dueDate})`);

    let reply = `Você possui **${pending.length} conta${pending.length === 1 ? '' : 's'} a pagar** em ${selectedMonth}, totalizando **${formatBRL(totalPending)}**:\n\n` + lines.join('\n');
    if (pending.length > 5) {
      reply += `\n*... e mais ${pending.length - 5} lançamento(s).*`;
    }

    return {
      handledLocally: true,
      message: reply,
      actionTaken: 'none',
      status: 'success',
    };
  }

  // 6F: Saldo Previsto / Resultado do Mês
  if (
    norm.includes('saldo previsto') ||
    norm.includes('quanto vai sobrar') ||
    norm.includes('como fecho o mes') ||
    norm.includes('resultado do mes') ||
    norm.includes('previsao do mes')
  ) {
    const received = transactions
      .filter((t) => t.type === 'income' && (t.status === 'received' || t.status === 'paid'))
      .reduce((s, t) => s + t.amountCents, 0);
    const paid = transactions
      .filter((t) => t.type === 'expense' && t.status === 'paid')
      .reduce((s, t) => s + t.amountCents, 0);
    const pendingIncome = transactions
      .filter((t) => t.type === 'income' && t.status === 'pending')
      .reduce((s, t) => s + t.amountCents, 0);
    const pendingExpense = transactions
      .filter((t) => t.type === 'expense' && t.status === 'pending')
      .reduce((s, t) => s + t.amountCents, 0);

    const netResult = received - paid;
    const forecast = netResult + (pendingIncome - pendingExpense);

    state.lastQuery = { type: 'forecast', month: selectedMonth };
    updateConversationState(state);

    return {
      handledLocally: true,
      message: `Em ${selectedMonth}:\n• **Resultado realizado atual:** ${formatBRL(netResult)}\n• **Saldo previsto final:** ${formatBRL(forecast)} (considerando receitas e despesas pendentes).`,
      actionTaken: 'none',
      status: 'success',
    };
  }

  // -------------------------------------------------------------
  // CASO 7: CADASTRO DE RECEITA OU DESPESA
  // -------------------------------------------------------------
  const isIncomeIntent = /\b(recebi|receber|caiu|entrou|ganhei|salario|salário|rendimento|vendi|lucro)\b/.test(norm);
  const isExpenseIntent = /\b(gastei|gasto|paguei|pagar|vou pagar|comprei|compra|debito|débito|boleto|fatura|abasteci|almocei|jantei)\b/.test(norm);

  if (isIncomeIntent || isExpenseIntent) {
    const type: 'income' | 'expense' = isIncomeIntent ? 'income' : 'expense';
    const amountCents = extractAmountCents(userMessage);
    const { dueDate, isFuture } = extractDate(userMessage, todayStr, selectedMonth);
    const { isInstallment, count: totalInstallments } = extractInstallments(userMessage);

    // Determina status
    let txStatus: 'paid' | 'received' | 'pending' = 'paid';
    if (type === 'income') {
      txStatus = isFuture || /\b(a receber|vai cair|vou receber)\b/.test(norm) ? 'pending' : 'received';
    } else {
      txStatus = isFuture || /\b(vou pagar|a pagar|vence|pagarei|tenho que pagar)\b/.test(norm) ? 'pending' : 'paid';
    }

    const cleanDesc = extractCleanDescription(userMessage, type);
    const matchedCategory = resolveCategory(cleanDesc, type, categories, userRules);
    const { account: matchedAccount } = resolveAccount(userMessage, accounts);

    // Se faltou o valor: cria rascunho parcial e faz pergunta curta
    if (!amountCents) {
      const partialDraft: InterpretedDraft = {
        description: cleanDesc,
        amountCents: 0,
        type,
        dueDate,
        categoryId: matchedCategory.id,
        categoryName: matchedCategory.name,
        accountId: matchedAccount.id,
        accountName: matchedAccount.name,
        status: txStatus,
        visibility: viewMode === 'shared' && !!spaceId ? 'shared' : 'personal',
        spaceId: viewMode === 'shared' ? spaceId : null,
        isInstallment,
        totalInstallments,
        rawText: userMessage,
        missingField: 'amount',
      };
      state.activeDraft = partialDraft;
      updateConversationState(state);

      return {
        handledLocally: true,
        message: `Qual foi o valor ${type === 'income' ? 'recebido' : 'gasto'} em **${cleanDesc}**?`,
        actionTaken: 'none',
        status: 'clarification',
        preparedDraft: partialDraft,
        preservedDraft: {
          description: cleanDesc,
          type,
          dueDate,
          rawText: userMessage,
        },
      };
    }

    // Todos os campos estão presentes: monta cartão de confirmação prévio
    const fullDraft: InterpretedDraft = {
      description: cleanDesc,
      amountCents,
      type,
      dueDate,
      categoryId: matchedCategory.id,
      categoryName: matchedCategory.name,
      accountId: matchedAccount.id,
      accountName: matchedAccount.name,
      status: txStatus,
      visibility: viewMode === 'shared' && !!spaceId ? 'shared' : 'personal',
      spaceId: viewMode === 'shared' ? spaceId : null,
      isInstallment,
      totalInstallments,
      rawText: userMessage,
    };
    state.activeDraft = fullDraft;
    updateConversationState(state);

    const typeLabel = type === 'income' ? 'Receita' : 'Despesa';
    const statusLabel = txStatus === 'pending' ? 'Pendente' : 'Realizado';

    return {
      handledLocally: true,
      message: `Identifiquei o lançamento de **${typeLabel}** (${statusLabel}) no valor de **${formatBRL(amountCents)}**. Confira os dados abaixo para confirmar ou editar:`,
      actionTaken: 'prepared_transaction',
      status: 'needs_confirmation',
      preparedDraft: fullDraft,
      suggestedAction: 'confirm',
      preservedDraft: {
        description: cleanDesc,
        amountCents,
        type,
        dueDate,
        rawText: userMessage,
      },
    };
  }

  // Não reconhecido pelo interpretador local simples
  return {
    handledLocally: false,
    message: '',
    status: 'clarification',
  };
}
