import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { authMiddleware, type AuthenticatedRequest } from '../auth.js';
import { db, getSaoPauloDateString, isValidDateString } from '../db.js';
import {
  PLAN_TYPES, PROPERTY_COSTS, VENDOR_STATES, planningDate,
  type BusinessEntry, type PlanningRecord, type Vendor,
} from '../../src/types/planning.js';

export const planningRouter = Router();
planningRouter.use(authMiddleware);

type Payload = Record<string, unknown>;
function fields(body: unknown): Payload {
  return typeof body === 'object' && body !== null && !Array.isArray(body) ? body as Payload : {};
}
function text(value: unknown, max = 500): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}
function cents(value: unknown, min = 0): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= 100_000_000_000;
}
function link(value: unknown): string | undefined {
  if (value === undefined || value === '') return '';
  if (typeof value !== 'string' || value.length > 1500) return;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch {}
}

export function context(req: AuthenticatedRequest) {
  const user = req.user!;
  if (req.query.viewMode !== 'shared') return { user, space: null, spaceId: null };
  const space = db.getSpaceForUser(user.id);
  if (space?.status !== 'active' || !space.partnerId) return null;
  return { user, space, spaceId: space.id };
}
function view(plan: PlanningRecord, ctx: NonNullable<ReturnType<typeof context>>) {
  const { links, requests: _requests, project: _project, ...details } = plan;
  const ids = ctx.space?.partnerId ? [ctx.space.creatorId, ctx.space.partnerId] : [ctx.user.id];
  const transactions = db.getTransactions(ctx.user.id, undefined, ctx.spaceId, ctx.spaceId ? 'shared' : 'me');
  const scoped = new Map(transactions.filter(tx => ctx.spaceId || tx.visibility === 'personal').map(tx => [tx.id, tx]));
  return {
    ...details, members: ids.map(id => ({ id, name: db.getUserById(id)?.name ?? 'Participante' })),
    commitments: links.flatMap(({ transactionId, kind }) => {
      const transaction = scoped.get(transactionId);
      return transaction ? [{ transaction, kind }] : [];
    }),
  };
}

planningRouter.get('/', (req: AuthenticatedRequest, res) => {
  const ctx = context(req);
  if (!ctx) return res.status(403).json({ error: 'O espaço compartilhado precisa estar ativo.' });
  res.json({ plans: db.getPlans(ctx.user.id, ctx.spaceId).filter(plan => plan.project?.origin !== 'project').map(plan => view(plan, ctx)) });
});

planningRouter.put('/:id', (req: AuthenticatedRequest, res) => {
  const ctx = context(req);
  if (!ctx) return res.status(403).json({ error: 'O espaço compartilhado precisa estar ativo.' });
  const id = req.params.id;
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) {
    return res.status(400).json({ error: 'Identificador inválido.' });
  }
  const plans = db.getPlans(ctx.user.id, ctx.spaceId).filter(plan => plan.project?.origin !== 'project');
  const current = plans.find(plan => plan.id === id);
  const body = fields(req.body);
  if (body.create !== true && !current) return res.status(404).json({ error: 'Plano não encontrado.' });
  const existing = plans.find(item => item.requests.includes('create:' + id));
  if (body.create === true && existing) return res.json({ plan: view(existing, ctx) });
  if (body.create === true && current) return res.status(409).json({ error: 'Identificador de envio em uso.' });
  const type = current?.type ?? text(body.type, 20);
  const name = text(body.name, 100);
  const documentUrl = link(body.documentUrl);
  const coverUrl = link(body.coverUrl);
  if (!Object.hasOwn(PLAN_TYPES, type) || !name || !cents(body.budgetCents) ||
      !cents(body.downPaymentCents ?? 0) || documentUrl === undefined || coverUrl === undefined ||
      (body.startDate && !isValidDateString(body.startDate)) ||
      (body.endDate && !isValidDateString(body.endDate))) {
    return res.status(400).json({ error: 'Confira nome, valores, datas e links HTTPS.' });
  }
  const startDate = text(body.startDate, 10);
  const endDate = text(body.endDate, 10);
  const downPaymentCents = Number(body.downPaymentCents ?? 0);
  if ((startDate && endDate && endDate < startDate) || downPaymentCents > body.budgetCents) {
    return res.status(400).json({ error: 'Confira a ordem das datas e o valor da entrada.' });
  }
  if (type === 'business' && ctx.spaceId) {
    return res.status(400).json({ error: 'Cadastre a empresa em Meu espaço para manter o caixa separado.' });
  }
  if (!current && plans.length >= 100) return res.status(409).json({ error: 'Limite de planos atingido.' });
  const plan: PlanningRecord = {
    id: current?.id ?? randomUUID(), ownerId: current?.ownerId ?? ctx.user.id,
    spaceId: ctx.spaceId, type: type as PlanningRecord['type'], name, startDate, endDate,
    budgetCents: body.budgetCents, downPaymentCents, documentUrl, coverUrl,
    address: text(body.address), institution: text(body.institution), terms: text(body.terms),
    description: text(body.description, 2000),
    links: current?.links ?? [], requests: current?.requests ?? [], vendors: current?.vendors ?? [],
    businessEntries: current?.businessEntries ?? [],
    project: current?.project,
  };
  // O identificador é global e gerado pelo servidor. A chave de envio identifica retentativas no escopo.
  if (!current) plan.requests.push('create:' + id);
  db.savePlan(ctx.user.id, plan);
  res.status(current ? 200 : 201).json({ plan: view(plan, ctx) });
});

planningRouter.post('/:id/commitments', (req: AuthenticatedRequest, res) => {
  const ctx = context(req);
  const plan = ctx && db.getPlans(ctx.user.id, ctx.spaceId).find(item => item.id === req.params.id && item.project?.origin !== 'project');
  if (!ctx || !plan || plan.type === 'business') return res.status(404).json({ error: 'Plano não encontrado.' });
  const body = fields(req.body);
  const key = text(body.requestId, 40);
  if (!/^[a-f0-9-]{36}$/.test(key)) return res.status(400).json({ error: 'Identificador de envio inválido.' });
  if (plan.requests.includes(key)) return res.json({ plan: view(plan, ctx) });
  const kind = text(body.kind, 32);
  if (plan.type === 'property' && !Object.hasOwn(PROPERTY_COSTS, kind)) {
    return res.status(400).json({ error: 'Escolha uma modalidade de pagamento.' });
  }
  const links = [...plan.links];
  const next = { ...plan, links, requests: [...plan.requests, key] };
  if (body.transactionId) {
    const tx = db.getTransactionById(text(body.transactionId, 80));
    if (!tx || (ctx.spaceId ? tx.visibility !== 'shared' || tx.spaceId !== ctx.spaceId :
        tx.visibility !== 'personal' || tx.userId !== ctx.user.id)) {
      return res.status(404).json({ error: 'Lançamento não encontrado neste espaço.' });
    }
    if (tx.type === 'transfer' || (plan.type === 'property' && tx.type !== 'expense')) {
      return res.status(400).json({ error: 'Tipo de lançamento incompatível.' });
    }
    const existing = db.getPlanLink(tx.id);
    if (existing?.planId === plan.id) return res.json({ plan: view(plan, ctx) });
    if (existing) return res.status(409).json({ error: 'Este lançamento já está vinculado a outro plano.' });
    if (links.length >= 2000) return res.status(409).json({ error: 'Limite de compromissos atingido.' });
    links.push({ transactionId: tx.id, kind });
    db.savePlan(ctx.user.id, next);
    return res.status(201).json({ plan: view(next, ctx) });
  }

  const description = text(body.description, 200);
  const { amountCents, dueDate } = body;
  const count = body.count ?? 1;
  const interval = body.interval ?? 1;
  const type = body.type === 'income' && plan.type !== 'property' ? 'income' : 'expense';
  const paidByUserId = text(body.paidByUserId, 80) || ctx.user.id;
  const percent = body.splitUserPercent ?? 50;
  const accountId = text(body.accountId, 80);
  const categoryId = text(body.categoryId, 80);
  if (!description || !cents(amountCents, 1) || !isValidDateString(dueDate) ||
      typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > 360 || (interval !== 1 && interval !== 12) ||
      links.length + count > 2000 || typeof percent !== 'number' || !Number.isFinite(percent) ||
      percent < 0 || percent > 100 || ![ctx.user.id, ctx.space?.creatorId, ctx.space?.partnerId].includes(paidByUserId) ||
      (accountId && (paidByUserId !== ctx.user.id || !db.getAccounts(ctx.user.id).some(account => account.id === accountId))) ||
      (categoryId && !db.getCategories(ctx.user.id).some(category => category.id === categoryId && category.type === type))) {
    return res.status(400).json({ error: 'Confira valores, vencimentos, quantidade, conta, categoria e responsável.' });
  }
  const dates = Array.from({ length: count }, (_, i) => planningDate(dueDate, i * interval));
  if (dates.some(date => !isValidDateString(date))) return res.status(400).json({ error: 'Vencimentos fora do calendário.' });
  db.writeAtomically(() => {
    dates.forEach((date, index) => {
      const result = db.createTransactionDetailed(ctx.user.id, {
        description: count > 1 ? `${description.slice(0, 185)} (${index + 1}/${count})` : description,
        amountCents, dueDate: date, status: 'pending', type, categoryId, accountId,
        spaceId: ctx.spaceId, visibility: ctx.spaceId ? 'shared' : 'personal', paidByUserId,
        splitType: percent === 50 ? 'equal' : 'custom', splitUserPercent: percent,
        notes: text(body.notes),
      });
      if (!result.data) throw new Error('Gravação de compromisso falhou.');
      links.push({ transactionId: result.data.id, kind });
    });
    db.savePlan(ctx.user.id, next);
  });
  res.status(201).json({ plan: view(next, ctx) });
});

planningRouter.put('/:id/commitments/:transactionId', (req: AuthenticatedRequest, res) => {
  const ctx = context(req);
  const plan = ctx && db.getPlans(ctx.user.id, ctx.spaceId).find(item => item.id === req.params.id && item.project?.origin !== 'project');
  if (!ctx || !plan) return res.status(404).json({ error: 'Plano não encontrado.' });
  const transaction = view(plan, ctx).commitments.find(item => item.transaction.id === req.params.transactionId)?.transaction;
  if (!transaction) return res.status(404).json({ error: 'Compromisso não encontrado.' });
  const { completed } = fields(req.body);
  if (typeof completed !== 'boolean') return res.status(400).json({ error: 'Informe o estado do pagamento.' });
  const status = completed ? (transaction.type === 'income' ? 'received' : 'paid') : 'pending';
  if (transaction.status !== status) {
    const result = db.updateTransactionDetailed(ctx.user.id, transaction.id, {
      status,
      paymentDate: completed ? getSaoPauloDateString() : null,
    });
    if (!result.success) return res.status(result.statusCode).json({ error: result.error });
  }
  res.json({ plan: view(plan, ctx) });
});

planningRouter.put('/:id/vendors/:vendorId', (req: AuthenticatedRequest, res) => {
  const ctx = context(req);
  const plan = ctx && db.getPlans(ctx.user.id, ctx.spaceId).find(item => item.id === req.params.id && item.project?.origin !== 'project');
  if (!ctx || !plan || plan.type !== 'wedding') return res.status(404).json({ error: 'Casamento não encontrado.' });
  const body = fields(req.body);
  const id = req.params.vendorId;
  const name = text(body.name, 100);
  const status = text(body.status, 20);
  const website = link(body.website);
  const photoUrl = link(body.photoUrl);
  const instagram = text(body.instagram, 100);
  const depositCents = body.depositCents ?? 0;
  const validUntil = body.validUntil ?? '';
  if (!/^[a-f0-9-]{36}$/.test(id) || !name || !Object.hasOwn(VENDOR_STATES, status) ||
      !cents(body.quoteCents) || !cents(depositCents) || depositCents > body.quoteCents ||
      website === undefined || photoUrl === undefined || (validUntil !== '' && !isValidDateString(validUntil))) {
    return res.status(400).json({ error: 'Confira fornecedor, status, orçamento e site HTTPS.' });
  }
  const vendor: Vendor = {
    id, name, status: status as Vendor['status'], quoteCents: body.quoteCents,
    category: text(body.category, 100), details: text(body.details), capacity: text(body.capacity, 50),
    terms: text(body.terms), contact: text(body.contact, 200), notes: text(body.notes), website,
    address: text(body.address), instagram, photoUrl, depositCents, validUntil,
  };
  const vendors = [...plan.vendors.filter(item => item.id !== id), vendor];
  if (vendors.length > 100) return res.status(409).json({ error: 'Limite de fornecedores atingido.' });
  const next = { ...plan, vendors };
  db.savePlan(ctx.user.id, next);
  res.json({ plan: view(next, ctx) });
});

planningRouter.put('/:id/business/:entryId', (req: AuthenticatedRequest, res) => {
  const ctx = context(req);
  const plan = ctx && db.getPlans(ctx.user.id, ctx.spaceId).find(item => item.id === req.params.id && item.project?.origin !== 'project');
  if (!ctx || !plan || plan.type !== 'business') return res.status(404).json({ error: 'Empresa não encontrada.' });
  const body = fields(req.body);
  const id = req.params.entryId;
  const description = text(body.description, 200);
  const category = text(body.category, 100);
  const { type, amountCents, dueDate, paymentDate } = body;
  if (!/^[a-f0-9-]{36}$/.test(id) || !description || !category || !cents(amountCents, 1) ||
      (type !== 'income' && type !== 'expense') || !isValidDateString(dueDate) ||
      !(paymentDate === '' || isValidDateString(paymentDate))) {
    return res.status(400).json({ error: 'Confira descrição, categoria, tipo, valor e datas.' });
  }
  const entry: BusinessEntry = { id, description, category, type, amountCents, dueDate, paymentDate };
  const businessEntries = [...plan.businessEntries.filter(item => item.id !== id), entry];
  if (businessEntries.length > 2000) return res.status(409).json({ error: 'Limite de lançamentos atingido.' });
  const next = { ...plan, businessEntries };
  db.savePlan(ctx.user.id, next);
  res.json({ plan: view(next, ctx) });
});
