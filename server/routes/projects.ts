import { randomUUID } from 'node:crypto';
import { Router, type Response } from 'express';
import { authMiddleware, type AuthenticatedRequest } from '../auth.js';
import { db, getSaoPauloDateString, isValidDateString, isValidMonth, type TransactionEntity, type UpdateEntityResult } from '../db.js';
import { expenseView, projectCaixinhas, projectMembers, projectPlans, projectScope, projectSettings,
  projectTransactions, projectView, splitExpense, type ProjectScope } from '../projects.js';
import { PLAN_TYPES, type PlanningRecord } from '../../src/types/planning.js';
import { PROJECT_FREQUENCIES, PROJECT_ICONS, PROJECT_METHODS, PROJECT_STATES,
  type ProjectExpense, type ProjectInstallmentPlan, type ProjectSettings } from '../../src/types/projects.js';

export const projectsRouter = Router();
projectsRouter.use(authMiddleware);

class ProjectError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function stop(message: string, status = 400): never {
  throw new ProjectError(status, message);
}

function fields(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) stop('Confira os dados enviados.');
  return value as Record<string, unknown>;
}

function text(value: unknown, max: number) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function cents(value: unknown, min = 0): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > 100_000_000_000) {
    stop('Informe um valor monetário válido.');
  }
  return value;
}

function date(value: unknown, optional = false): string {
  if (optional && value === '') return '';
  if (!isValidDateString(value)) stop('Informe uma data válida.');
  return value;
}

function keys<T extends Record<string, string>>(values: T, value: unknown, label: string): keyof T & string {
  if (typeof value !== 'string' || !Object.hasOwn(values, value)) stop(label);
  return value;
}

function uuid(value: string) {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value)) stop('Identificador inválido.');
  return value;
}

function ids(value: unknown, limit: number): string[] {
  if (!Array.isArray(value) || value.length > limit ||
    value.some(item => typeof item !== 'string' || !item || item.length > 80) ||
    new Set(value).size !== value.length) stop('Confira os itens selecionados.');
  return value;
}

function safeCover(value: unknown) {
  if (!value) return '';
  try {
    if (typeof value === 'string' && value.length <= 1500) {
      const url = new URL(value);
      if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
    }
  } catch {}
  return stop('Use um endereço HTTPS válido para a imagem.');
}

function resolve<T>(result: UpdateEntityResult<T>): T {
  if (!result.success || !result.data) stop(result.error ?? 'Não foi possível gravar o lançamento.', result.statusCode);
  return result.data;
}

function inScope(handler: (req: AuthenticatedRequest, res: Response, scope: ProjectScope) => unknown) {
  return (req: AuthenticatedRequest, res: Response, next: (error?: unknown) => void) => {
    try {
      const scope = projectScope(req.user!.id, req.query.viewMode === 'shared');
      if (!scope) stop('O espaço compartilhado precisa estar ativo.', 403);
      handler(req, res, scope);
    } catch (error) {
      if (error instanceof ProjectError) res.status(error.status).json({ error: error.message });
      else next(error);
    }
  };
}

function find(scope: ProjectScope, id: string) {
  const plan = projectPlans(scope).find(item => item.id === id);
  if (!plan) stop('Projeto não encontrado.', 404);
  return plan;
}

function currentRevision(settings: ProjectSettings, revision: unknown) {
  if (settings.revision !== revision) stop('O projeto mudou. Atualize a tela antes de salvar.', 409);
}

function editableExpense(plan: PlanningRecord, id: string) {
  const settings = projectSettings(plan);
  const expense = settings.expenses.find(item => item.id === id);
  if (!expense) stop('Despesa não encontrada.', 404);
  return { settings, expense };
}

function write(scope: ProjectScope, plan: PlanningRecord, settings: ProjectSettings) {
  const next = { ...plan, project: { ...settings, revision: settings.revision + 1 } };
  db.savePlan(scope.userId, next);
  return next;
}

function updateExpense(settings: ProjectSettings, expense: ProjectExpense) {
  return { ...settings, expenses: settings.expenses.some(item => item.id === expense.id)
    ? settings.expenses.map(item => item.id === expense.id ? expense : item)
    : [...settings.expenses, expense] };
}

projectsRouter.get('/', inScope((_req, res, scope) => {
  const transactions = projectTransactions(scope);
  const caixinhas = projectCaixinhas(scope);
  const today = getSaoPauloDateString();
  res.json({ projects: projectPlans(scope).map(plan => {
    const { id, name, type, endDate, status, icon, coverUrl, summary } = projectView(plan, scope, today, transactions, caixinhas);
    return { id, name, type, endDate, status, icon, coverUrl, summary };
  }) });
}));

projectsRouter.get('/options', inScope((req, res, scope) => {
  const projectId = typeof req.query.projectId === 'string' ? find(scope, req.query.projectId).id : '';
  const search = text(req.query.search, 150).toLocaleLowerCase('pt-BR');
  const available = req.query.transactions === 'true' ? projectTransactions(scope)
    .filter(tx => !db.getPlanLink(tx.id) && tx.description.toLocaleLowerCase('pt-BR').includes(search))
    .sort((a, b) => b.dueDate.localeCompare(a.dueDate)).slice(0, 150) : [];
  res.json({
    members: projectMembers(scope), today: getSaoPauloDateString(), transactions: available,
    caixinhas: projectCaixinhas(scope).flatMap(({ id, name, currentBalanceCents }) => {
      const linked = db.getProjectSavingsLink(id);
      return !linked || linked === projectId ? [{ id, name, currentBalanceCents }] : [];
    }),
  });
}));

projectsRouter.get('/:id', inScope((req, res, scope) => {
  res.json({ project: projectView(find(scope, req.params.id), scope) });
}));

projectsRouter.put('/:id', inScope((req, res, scope) => {
  const id = uuid(req.params.id);
  const body = fields(req.body);
  const projects = projectPlans(scope);
  const key = 'project:' + scope.userId + ':' + id;
  const existing = projects.find(item => item.id === id);
  const replay = body.create === true && projects.find(item => item.requests.includes(key));
  if (replay) return res.json({ project: projectView(replay, scope) });
  if (body.create !== true && !existing) stop('Projeto não encontrado.', 404);
  if (existing && body.create === true) stop('Identificador em uso.', 409);
  if (!existing && projectPlans(scope).length >= 100) stop('Limite de projetos atingido.', 409);
  const name = text(body.name, 100);
  const type = keys(PLAN_TYPES, body.type, 'Escolha uma categoria.');
  if (!name || type === 'property') stop('Confira o nome e a categoria do projeto.');
  if (existing?.project?.origin !== 'project' && existing && type !== existing.type) {
    stop('A categoria de um projeto anterior precisa ser preservada.');
  }
  const budgetCents = cents(body.budgetCents, existing && existing.budgetCents === 0 ? 0 : 1);
  if (existing && budgetCents < existing.downPaymentCents) stop('O orçamento não pode ser menor que a entrada já registrada.');
  const startDate = date(body.startDate, !!existing && !existing.startDate);
  const endDate = date(body.endDate, !!existing && !existing.endDate);
  if (startDate && endDate && startDate > endDate) stop('A data final precisa ser igual ou posterior ao início.');
  const responsibleIds = ids(body.responsibleIds, scope.memberIds.length);
  if (!responsibleIds.length || responsibleIds.some(item => !scope.memberIds.includes(item))) {
    stop('Selecione os responsáveis entre os participantes do espaço.');
  }
  const firstShareCents = body.firstShareCents == null ? null : cents(body.firstShareCents);
  if (firstShareCents !== null && (!scope.spaceId || firstShareCents > budgetCents)) stop('Confira a divisão do orçamento.');
  const plan: PlanningRecord = existing ?? {
    id: randomUUID(), name, type, budgetCents, startDate, endDate, ownerId: scope.userId, spaceId: scope.spaceId,
    downPaymentCents: 0, address: '', institution: '', terms: '', description: '', documentUrl: '',
    coverUrl: '', links: [], requests: [key], vendors: [], businessEntries: [],
  };
  const settings = existing ? projectSettings(plan) : { ...projectSettings(plan), origin: 'project' as const, revision: -1 };
  if (existing) currentRevision(settings, body.revision);
  const status = keys(PROJECT_STATES, body.status, 'Escolha um status.');
  const icon = keys(PROJECT_ICONS, body.icon, 'Escolha um ícone.');
  const updated = write(scope, { ...plan, name, type, budgetCents, startDate, endDate,
    description: text(body.description, 2000), coverUrl: safeCover(body.coverUrl) },
  { ...settings, status, icon, responsibleIds, firstShareCents });
  res.status(existing ? 200 : 201).json({ project: projectView(updated, scope) });
}));

projectsRouter.delete('/:id', inScope((req, res, scope) => {
  const plan = find(scope, req.params.id);
  if (plan.ownerId !== scope.userId) stop('Somente quem criou o projeto pode excluí-lo.', 403);
  const settings = projectSettings(plan);
  currentRevision(settings, fields(req.body).revision);
  write(scope, plan, { ...settings, deleted: true });
  res.json({ deleted: true });
}));

projectsRouter.put('/:id/savings', inScope((req, res, scope) => {
  const plan = find(scope, req.params.id);
  const settings = projectSettings(plan);
  const body = fields(req.body);
  currentRevision(settings, body.revision);
  const savingsIds = ids(body.savingsIds, 50);
  const caixinhas = projectCaixinhas(scope).filter(item => savingsIds.includes(item.id));
  if (caixinhas.length !== savingsIds.length) stop('Uma caixinha não pertence a este espaço.', 404);
  if (savingsIds.some(id => {
    const linked = db.getProjectSavingsLink(id);
    return linked && linked !== plan.id;
  })) stop('Uma caixinha já está vinculada a outro projeto.', 409);
  const today = getSaoPauloDateString();
  const month = today.slice(0, 7);
  const changed = savingsIds.length !== settings.savingsIds.length || savingsIds.some(id => !settings.savingsIds.includes(id));
  const savingsHistory = changed ? [
    ...settings.savingsHistory.filter(point => point.month < month),
    { month, amountCents: caixinhas.reduce((total, item) => total + item.currentBalanceCents, 0) },
  ].slice(-120) : settings.savingsHistory;
  const updated = write(scope, plan, {
    ...settings, savingsIds, savingsHistory, savingsBasisMonth: changed ? month : settings.savingsBasisMonth,
    savingsGoalCents: body.savingsGoalCents == null ? null : cents(body.savingsGoalCents),
  });
  res.json({ project: projectView(updated, scope, today) });
}));

projectsRouter.put('/:id/expenses/:expenseId', inScope((req, res, scope) => {
  const plan = find(scope, req.params.id);
  const settings = projectSettings(plan);
  const id = uuid(req.params.expenseId);
  const body = fields(req.body);
  const existing = settings.expenses.find(item => item.id === id);
  if (existing && body.create === true) return res.json({ project: projectView(plan, scope) });
  if (!existing && body.create !== true) stop('Despesa não encontrada.', 404);
  currentRevision(settings, body.revision);
  if (!existing && settings.expenses.length >= 300) stop('Limite de despesas atingido.', 409);
  const description = text(body.description, 180);
  if (!description) stop('Informe a descrição da despesa.');
  const categoryId = text(body.categoryId, 80);
  if (categoryId && categoryId !== existing?.categoryId &&
    !db.getCategories(scope.userId).some(category => category.id === categoryId && category.type === 'expense')) {
    stop('Categoria de despesa não encontrada.', 404);
  }
  const contractedDate = date(body.contractedDate, true);
  if (contractedDate > getSaoPauloDateString()) stop('A contratação precisa ter acontecido até hoje.');
  const amountCents = cents(body.amountCents, 1);
  const transactionIds = existing?.transactionIds ?? [];
  const linked = projectTransactions(scope).filter(tx => transactionIds.includes(tx.id));
  const reserved = (existing?.installmentPlans ?? []).filter(item => !item.scheduled).reduce((sum, item) => sum + item.amountCents, 0);
  if ((!contractedDate && linked.length) || amountCents < reserved + linked.reduce((sum, tx) => sum + tx.amountCents, 0)) {
    stop('Preserve o valor dos lançamentos vinculados e dos lotes planejados.', 409);
  }
  const expense: ProjectExpense = {
    id, description, categoryId, contractedDate, amountCents, transactionIds, installmentPlans: existing?.installmentPlans,
    generatedTransactionIds: existing?.generatedTransactionIds,
    vendor: text(body.vendor, 160), method: keys(PROJECT_METHODS, body.method, 'Escolha uma forma de pagamento.'),
    frequency: keys(PROJECT_FREQUENCIES, body.frequency, 'Escolha uma frequência.'),
  };
  res.status(existing ? 200 : 201).json({ project: projectView(write(scope, plan, updateExpense(settings, expense)), scope) });
}));

projectsRouter.delete('/:id/expenses/:expenseId', inScope((req, res, scope) => {
  const plan = find(scope, req.params.id);
  const { settings, expense } = editableExpense(plan, req.params.expenseId);
  currentRevision(settings, fields(req.body).revision);
  if (expense.transactionIds.length) stop('A despesa tem histórico de lançamentos vinculado.', 409);
  const updated = write(scope, plan, { ...settings, expenses: settings.expenses.filter(item => item.id !== expense.id) });
  res.json({ project: projectView(updated, scope) });
}));

projectsRouter.put('/:id/expenses/:expenseId/terms/:termId', inScope((req, res, scope) => {
  const plan = find(scope, req.params.id);
  const { settings, expense } = editableExpense(plan, req.params.expenseId);
  const id = uuid(req.params.termId);
  const body = fields(req.body);
  const previous = expense.installmentPlans ?? [];
  const term = previous.find(item => item.id === id);
  if (term && body.create === true) return res.json({ project: projectView(plan, scope) });
  currentRevision(settings, body.revision);
  if (term?.scheduled) stop('Edite os vencimentos já agendados diretamente nas parcelas.', 409);
  if (!term && body.create !== true) stop('Lote não encontrado.', 404);
  if (!term && previous.length >= 100) stop('Limite de lotes atingido.', 409);
  const name = text(body.name, 100);
  const amountCents = cents(body.amountCents, 1);
  const count = body.count;
  const firstMonth = body.firstMonth ?? '';
  const lastMonth = body.lastMonth ?? '';
  if (!name || typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > 360 || count > amountCents ||
      !((firstMonth === '' && lastMonth === '') ||
      (isValidMonth(firstMonth) && isValidMonth(lastMonth) && firstMonth <= lastMonth))) {
    stop('Confira nome, quantidade e intervalo de meses do lote.');
  }
  const scoped = new Map(projectTransactions(scope).map(tx => [tx.id, tx]));
  const { freeToScheduleCents } = expenseView(expense, scoped);
  if (amountCents > freeToScheduleCents + (term?.amountCents ?? 0)) stop('O lote excede o saldo disponível.');
  const nextTerm: ProjectInstallmentPlan = { id, name, amountCents, count, firstMonth, lastMonth };
  const installmentPlans = term ? previous.map(item => item.id === id ? nextTerm : item) : [...previous, nextTerm];
  const updated = write(scope, plan, updateExpense(settings, { ...expense, installmentPlans }));
  res.json({ project: projectView(updated, scope) });
}));

projectsRouter.delete('/:id/expenses/:expenseId/terms/:termId', inScope((req, res, scope) => {
  const plan = find(scope, req.params.id);
  const { settings, expense } = editableExpense(plan, req.params.expenseId);
  currentRevision(settings, fields(req.body).revision);
  const term = expense.installmentPlans?.find(item => item.id === req.params.termId);
  if (!term) stop('Lote não encontrado.', 404);
  if (term.scheduled) stop('O lote já tem parcelas no calendário financeiro.', 409);
  const updated = write(scope, plan, updateExpense(settings, {
    ...expense, installmentPlans: expense.installmentPlans!.filter(item => item.id !== term.id),
  }));
  res.json({ project: projectView(updated, scope) });
}));

function makeTransaction(scope: ProjectScope, plan: PlanningRecord, expense: Pick<ProjectExpense, 'description' | 'categoryId'>,
  values: Pick<TransactionEntity, 'amountCents' | 'dueDate' | 'status' | 'paymentDate' | 'paidByUserId' | 'accountId'>,
  original?: TransactionEntity, splitPaidShare?: number) {
  const settings = projectSettings(plan);
  const custom = scope.spaceId && (original ? splitPaidShare !== undefined : settings.firstShareCents !== null);
  const firstShare = splitExpense(values.amountCents, settings.firstShareCents, plan.budgetCents);
  const ownShare = splitPaidShare ?? (scope.memberIds[0] === scope.userId ? firstShare : values.amountCents - firstShare);
  const splitUserPercent = custom ? ownShare / values.amountCents * 100 : 50;
  return resolve(db.createTransactionDetailed(original?.userId ?? scope.userId, {
    ...values, type: 'expense', spaceId: scope.spaceId, visibility: scope.spaceId ? 'shared' : 'personal',
    description: expense.description,
    categoryId: original?.categoryId ?? (db.getCategories(scope.userId).some(item => item.id === expense.categoryId)
      ? expense.categoryId : ''),
    splitUserPercent, splitType: custom ? 'custom' : 'equal',
  }));
}

projectsRouter.post('/:id/expenses/:expenseId/installments', inScope((req, res, scope) => {
  const plan = find(scope, req.params.id);
  const { settings, expense } = editableExpense(plan, req.params.expenseId);
  const body = fields(req.body);
  currentRevision(settings, body.revision);
  if (!expense.contractedDate) stop('Confirme a contratação antes de registrar parcelas.');
  const scoped = new Map(projectTransactions(scope).map(tx => [tx.id, tx]));
  const { freeToScheduleCents, unallocatedCents } = expenseView(expense, scoped);
  const term = body.termId === undefined ? undefined : expense.installmentPlans?.find(item => item.id === body.termId);
  if (body.termId !== undefined && (!term || term.scheduled)) stop('Lote sem vencimento não encontrado.', 404);
  const transactionIds = ids(body.transactionIds ?? [], 120);
  const rawInstallments = body.installments ?? [];
  if (!Array.isArray(rawInstallments) || rawInstallments.length > 360 ||
    (!rawInstallments.length && !transactionIds.length) ||
    expense.transactionIds.length + rawInstallments.length + transactionIds.length > 2000) stop('Confira a quantidade de parcelas.');
  const existing = transactionIds.map(id => {
    const tx = scoped.get(id);
    if (!tx) stop('Lançamento não encontrado neste espaço.', 404);
    if (db.getPlanLink(id)) stop('Um lançamento já pertence a outro compromisso.', 409);
    return tx;
  });
  const installments = rawInstallments.map(raw => {
    const item = fields(raw);
    return { dueDate: date(item.dueDate), amountCents: cents(item.amountCents, 1) };
  });
  const items = [...existing, ...installments];
  const total = items.reduce((sum, item) => sum + item.amountCents, 0);
  if (term && (total !== term.amountCents || items.length !== term.count ||
    (term.firstMonth && items.some(item => item.dueDate.slice(0, 7) < term.firstMonth || item.dueDate.slice(0, 7) > term.lastMonth)))) {
    stop('Confirme todos os valores e vencimentos do intervalo planejado.');
  }
  if (total > Math.min(unallocatedCents, freeToScheduleCents + (term?.amountCents ?? 0))) {
    stop('O total selecionado precisa caber no saldo sem vencimento.');
  }
  const updated = db.writeAtomically(() => {
    const transactions = installments.map(item => makeTransaction(scope, plan, expense, {
      ...item, accountId: '', status: 'pending', paymentDate: null, paidByUserId: scope.userId,
    }));
    return write(scope, plan, updateExpense(settings, {
      ...expense, transactionIds: [...expense.transactionIds, ...existing.map(tx => tx.id), ...transactions.map(tx => tx.id)],
      installmentPlans: expense.installmentPlans?.map(item => item.id === term?.id ? { ...item, scheduled: true } : item),
      generatedTransactionIds: [...(expense.generatedTransactionIds ?? []), ...transactions.map(tx => tx.id)],
    }));
  });
  res.status(201).json({ project: projectView(updated, scope) });
}));

projectsRouter.put('/:id/expenses/:expenseId/installments/:transactionId', inScope((req, res, scope) => {
  const plan = find(scope, req.params.id);
  const { settings, expense } = editableExpense(plan, req.params.expenseId);
  const body = fields(req.body);
  currentRevision(settings, body.revision);
  const scoped = new Map(projectTransactions(scope).map(tx => [tx.id, tx]));
  const tx = scoped.get(req.params.transactionId);
  if (!tx || !expense.transactionIds.includes(tx.id)) stop('Parcela não encontrada.', 404);
  if (tx.status !== 'pending' || body.expectedAmountCents !== tx.amountCents || body.expectedDueDate !== tx.dueDate) {
    stop('A parcela mudou. Atualize a tela.', 409);
  }
  const dueDate = date(body.dueDate);
  const amountCents = cents(body.amountCents, 1);
  if (amountCents > expenseView(expense, scoped).freeToScheduleCents + tx.amountCents) {
    stop('O novo valor excede o saldo disponível neste contrato.');
  }
  const updated = db.writeAtomically(() => {
    resolve(db.updateTransactionDetailed(scope.userId, tx.id, { dueDate, amountCents }));
    return write(scope, plan, settings);
  });
  res.json({ project: projectView(updated, scope) });
}));

projectsRouter.delete('/:id/expenses/:expenseId/installments/:transactionId', inScope((req, res, scope) => {
  const plan = find(scope, req.params.id);
  const { settings, expense } = editableExpense(plan, req.params.expenseId);
  const body = fields(req.body);
  currentRevision(settings, body.revision);
  const tx = projectTransactions(scope).find(item => item.id === req.params.transactionId);
  if (!tx || !expense.transactionIds.includes(tx.id)) stop('Parcela não encontrada.', 404);
  if (tx.status !== 'pending' || body.expectedAmountCents !== tx.amountCents || body.expectedDueDate !== tx.dueDate) {
    stop('A parcela mudou. Atualize a tela.', 409);
  }
  const updated = db.writeAtomically(() => {
    if (expense.generatedTransactionIds?.includes(tx.id)) resolve(db.deleteTransactionDetailed(scope.userId, tx.id));
    return write(scope, plan, updateExpense(settings, {
      ...expense, transactionIds: expense.transactionIds.filter(id => id !== tx.id),
      generatedTransactionIds: expense.generatedTransactionIds?.filter(id => id !== tx.id),
    }));
  });
  res.json({ project: projectView(updated, scope) });
}));

projectsRouter.post('/:id/payments', inScope((req, res, scope) => {
  const plan = find(scope, req.params.id);
  const settings = projectSettings(plan);
  const body = fields(req.body);
  const request = scope.userId + ':' + uuid(text(body.requestId, 80));
  if (settings.lastPaymentRequest === request) return res.json({ project: projectView(plan, scope) });
  currentRevision(settings, body.revision);
  const transactionIds = ids(body.transactionIds, 360);
  if (!transactionIds.length) stop('Selecione ao menos uma parcela.');
  const scoped = new Map(projectTransactions(scope).map(tx => [tx.id, tx]));
  const selected = transactionIds.map(id => {
    const tx = scoped.get(id);
    const expense = settings.expenses.find(item => item.transactionIds.includes(id));
    const legacy = plan.links.find(link => link.transactionId === id);
    if (!tx || (!expense && !legacy)) stop('Parcela não encontrada.', 404);
    if (tx.status !== 'pending') stop('Uma das parcelas já foi paga. Atualize a tela.', 409);
    return { tx, expense, legacy };
  });
  const paymentDate = date(body.paymentDate);
  if (paymentDate > getSaoPauloDateString()) stop('A data do pagamento precisa ser hoje ou anterior.');
  const payer = text(body.paidByUserId, 80);
  if (!scope.memberIds.includes(payer)) stop('O pagador precisa pertencer ao espaço.');
  const accountId = text(body.accountId, 80);
  if (accountId && (payer !== scope.userId || !db.getAccounts(scope.userId).some(item => item.id === accountId))) {
    stop('Escolha uma conta do próprio pagador.', 403);
  }
  const amount = body.amountCents === undefined ? undefined : cents(body.amountCents, 1);
  const total = selected.reduce((sum, item) => sum + item.tx.amountCents, 0);
  if (body.expectedAmountCents !== total) stop('O valor das parcelas mudou. Atualize a tela.', 409);
  if (amount !== undefined && (selected.length !== 1 || amount > total)) stop('Confira o valor do pagamento.');
  const updated = db.writeAtomically(() => {
    let next: ProjectSettings = { ...settings, lastPaymentRequest: request };
    const legacyLinks = [...plan.links];
    for (const { tx, expense, legacy } of selected) {
      const chosenAccount = accountId || ((tx.paidByUserId ?? tx.userId) === payer ? tx.accountId : '');
      if (amount !== undefined && amount < tx.amountCents) {
        if ((expense?.transactionIds.length ?? legacyLinks.length) >= 2000) stop('Registre o pagamento integral desta parcela.');
        const remaining = tx.amountCents - amount;
        let paidShare: number | undefined;
        let remainderShare: number | undefined;
        if (tx.splitType === 'custom' && tx.splitUserPercent !== undefined) {
          const originalShare = Math.round(tx.amountCents * tx.splitUserPercent / 100);
          paidShare = Math.round(amount * tx.splitUserPercent / 100);
          remainderShare = (originalShare - paidShare) / remaining * 100;
        }
        resolve(db.updateTransactionDetailed(scope.userId, tx.id, {
          amountCents: remaining, ...(remainderShare === undefined ? {} : { splitUserPercent: remainderShare }),
        }));
        const paid = makeTransaction(scope, plan, expense ?? tx, {
          amountCents: amount, dueDate: paymentDate, accountId: chosenAccount,
          status: 'paid', paidByUserId: payer, paymentDate,
        }, tx, paidShare);
        if (expense) next = updateExpense(next, { ...expense, transactionIds: [...expense.transactionIds, paid.id] });
        else if (legacy) legacyLinks.push({ transactionId: paid.id, kind: legacy.kind });
      } else {
        resolve(db.updateTransactionDetailed(scope.userId, tx.id, {
          status: 'paid', paymentDate, paidByUserId: payer, accountId: chosenAccount,
        }));
      }
    }
    return write(scope, { ...plan, links: legacyLinks }, next);
  });
  res.json({ project: projectView(updated, scope) });
}));
