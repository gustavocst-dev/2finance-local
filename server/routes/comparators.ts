import { Router } from 'express';
import { authMiddleware, type AuthenticatedRequest } from '../auth.js';
import { db, getSaoPauloDateString, isValidDateString } from '../db.js';
import { COMPARATOR_MODELS, OPTION_STATUS, comparatorCosts, type ComparatorOption, type Comparator, type ComparatorModel, type ComparatorRecord, type Criterion } from '../../src/types/comparators.js';
import { planningDate } from '../../src/types/planning.js';
import { context } from './planning.js';

export const comparatorsRouter = Router();
comparatorsRouter.use(authMiddleware);

function view({ ownerId: _owner, spaceId: _space, ...comparator }: ComparatorRecord): Comparator {
  return comparator;
}

comparatorsRouter.get('/', (req: AuthenticatedRequest, res) => {
  const ctx = context(req);
  if (!ctx) return res.status(403).json({ error: 'O espaço compartilhado precisa estar ativo.' });
  return res.json({ comparators: db.getComparators(ctx.user.id, ctx.spaceId).map(view) });
});

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
function fields(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}
function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}
function validId(value: unknown): value is string {
  return typeof value === 'string' && uuid.test(value);
}

comparatorsRouter.put('/:id', (req: AuthenticatedRequest, res) => {
  const ctx = context(req);
  if (!ctx) return res.status(403).json({ error: 'O espaço compartilhado precisa estar ativo.' });
  const { id } = req.params;
  const body = fields(req.body);
  const list = db.getComparators(ctx.user.id, ctx.spaceId);
  const current = list.find(item => item.id === id);
  if (!validId(id)) return res.status(400).json({ error: 'Identificador do comparador inválido.' });
  const creating = body.create === true;
  if (creating && current && !current.legacyType && current.ownerId === ctx.user.id) return res.json({ comparator: view(current) });
  if (creating && (current || list.length >= 100)) return res.status(409).json({ error: 'O comparador já existe ou o limite foi atingido.' });
  if (!creating && !current) return res.status(404).json({ error: 'Comparador não encontrado.' });
  if (current && current.revision !== body.revision) {
    return res.status(409).json({ error: 'O comparador foi atualizado. Volte à lista e recarregue para tentar de novo.' });
  }
  const name = cleanText(body.name, 100);
  const model = current?.model ?? body.model;
  const quantityFields = fields(body.quantity);
  const label = cleanText(quantityFields.label, 45);
  const amount = quantityFields.amount;
  const quantity = integer(amount, 1, 1_000_000) && label ? { amount, label } : null;
  if (!name || typeof model !== 'string' || !Object.hasOwn(COMPARATOR_MODELS, model) ||
      (body.quantity !== null && !quantity) || !Array.isArray(body.criteria) || body.criteria.length > 20) {
    return res.status(400).json({ error: 'Confira nome, modelo, quantidade e critérios.' });
  }
  const criteria: Criterion[] = [];
  for (const entry of body.criteria) {
    const criterion = fields(entry);
    const criterionName = cleanText(criterion.name, 60);
    if (!validId(criterion.id) || !criterionName || !integer(criterion.weight, 0, 5) ||
        criteria.some(item => item.id === criterion.id)) {
      return res.status(400).json({ error: 'Use critérios com nome e peso inteiro de 0 a 5.' });
    }
    criteria.push({ id: criterion.id, name: criterionName, weight: criterion.weight });
  }
  const ids = new Set(criteria.map(criterion => criterion.id));
  const next: ComparatorRecord = {
    ...current, id, name, model: model as ComparatorModel, quantity, criteria,
    ownerId: current?.ownerId ?? ctx.user.id, spaceId: ctx.spaceId, revision: (current?.revision ?? 0) + 1,
    options: (current?.options ?? []).map(option => ({
      ...option, ratings: Object.fromEntries(Object.entries(option.ratings).filter(([key]) => ids.has(key))),
    })),
  };
  db.saveComparator(ctx.user.id, next);
  return res.status(current ? 200 : 201).json({ comparator: view(next) });
});

function decimal(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

comparatorsRouter.put('/:id/options/:optionId', (req: AuthenticatedRequest, res) => {
  const ctx = context(req);
  if (!ctx) return res.status(403).json({ error: 'O espaço compartilhado precisa estar ativo.' });
  const current = db.getComparators(ctx.user.id, ctx.spaceId).find(item => item.id === req.params.id);
  if (!current) return res.status(404).json({ error: 'Comparador não encontrado.' });
  const body = fields(req.body);
  if (current.revision !== body.revision) {
    return res.status(409).json({ error: 'O comparador foi atualizado. Volte à lista e recarregue para tentar de novo.' });
  }

  const id = req.params.optionId;
  const existing = current.options.find(option => option.id === id);
  const name = cleanText(body.name, 100);
  const { priceCents, downPaymentPercent, installments, monthlyInterestPercent, status } = body;
  if (!validId(id) || !name || !integer(priceCents, 0, 100_000_000_000) || !decimal(downPaymentPercent, 0, 100) ||
      !integer(installments, 1, 360) || !decimal(monthlyInterestPercent, 0, 100) ||
      typeof status !== 'string' || !Object.hasOwn(OPTION_STATUS, status)) {
    return res.status(400).json({ error: 'Confira nome, preço, entrada (0 a 100%), parcelas (1 a 360) e juros (0 a 100%).' });
  }
  if (!existing && current.options.length >= 50) return res.status(409).json({ error: 'Limite de 50 opções atingido.' });

  if (current.decision && (
      (current.decision.optionId !== id && status === 'chosen') ||
      (current.decision.optionId === id && (!existing || status !== 'chosen' || existing.priceCents !== priceCents ||
        existing.downPaymentPercent !== downPaymentPercent || existing.installments !== installments ||
        existing.monthlyInterestPercent !== monthlyInterestPercent))
  )) return res.status(409).json({ error: 'Esta decisão já gerou registros. Edite os valores diretamente em Caixinhas ou Lançamentos.' });

  const ratings: ComparatorOption['ratings'] = {};
  const submitted = fields(body.ratings);
  for (const { id: criterionId } of current.criteria) {
    const rating = submitted[criterionId];
    if (rating === undefined) continue;
    if (!integer(rating, 1, 5)) return res.status(400).json({ error: 'Use notas inteiras de 1 a 5.' });
    ratings[criterionId] = rating;
  }
  const option: ComparatorOption = {
    id, name, priceCents, downPaymentPercent, installments, monthlyInterestPercent, ratings,
    location: cleanText(body.location, 200), description: cleanText(body.description, 1500),
    status: status as ComparatorOption['status'], comments: existing?.comments ?? [],
  };
  const options = current.options.map(item => {
    if (item.id === id) return option;
    if (status === 'chosen' && item.status === 'chosen') return { ...item, status: 'reviewing' as const };
    return item;
  });
  if (!existing) options.push(option);
  const next = { ...current, options, revision: current.revision + 1 };
  db.saveComparator(ctx.user.id, next);
  return res.status(existing ? 200 : 201).json({ comparator: view(next) });
});

comparatorsRouter.post('/:id/options/:optionId/comments', (req: AuthenticatedRequest, res) => {
  const ctx = context(req);
  if (!ctx) return res.status(403).json({ error: 'O espaço compartilhado precisa estar ativo.' });
  const current = db.getComparators(ctx.user.id, ctx.spaceId).find(item => item.id === req.params.id);
  const option = current?.options.find(item => item.id === req.params.optionId);
  if (!current || !option) return res.status(404).json({ error: 'Opção não encontrada.' });
  const body = fields(req.body);
  const id = body.id;
  const message = cleanText(body.text, 1000);
  if (!validId(id) || !message) return res.status(400).json({ error: 'Escreva um comentário antes de enviar.' });
  if (option.comments.some(item => item.id === id)) return res.json({ comparator: view(current) });
  if (option.comments.length >= 30) return res.status(409).json({ error: 'Limite de 30 comentários nesta opção.' });
  const comment = { id, text: message, date: new Date().toISOString() };
  const next = {
    ...current, revision: current.revision + 1,
    options: current.options.map(item => item.id === option.id ? { ...item, comments: [...item.comments, comment] } : item),
  };
  db.saveComparator(ctx.user.id, next);
  return res.status(201).json({ comparator: view(next) });
});

comparatorsRouter.post('/:id/decision', (req: AuthenticatedRequest, res) => {
  const ctx = context(req);
  if (!ctx) return res.status(403).json({ error: 'O espaço compartilhado precisa estar ativo.' });
  const current = db.getComparators(ctx.user.id, ctx.spaceId).find(item => item.id === req.params.id);
  if (!current) return res.status(404).json({ error: 'Comparador não encontrado.' });
  const { optionId, kind, revision, confirmed, dueDate } = fields(req.body);
  if (confirmed !== true || (kind !== 'goal' && kind !== 'payables')) {
    return res.status(400).json({ error: 'Confirme a criação da meta ou das contas a pagar.' });
  }
  if (current.decision) {
    if (current.decision.optionId === optionId && current.decision.kind === kind) return res.json({ comparator: view(current) });
    return res.status(409).json({ error: 'Já há registros financeiros vinculados à decisão.' });
  }
  if (current.revision !== revision) return res.status(409).json({ error: 'O comparador mudou. Recarregue e confira os valores antes de confirmar.' });
  const option = current.options.find(item => item.id === optionId && item.status === 'chosen');
  if (!option) return res.status(400).json({ error: 'Marque uma opção como Escolhida primeiro.' });

  const costs = comparatorCosts(option);
  if (costs.totalCents <= 0 || (kind === 'goal' && costs.totalCents > 100_000_000_000)) {
    return res.status(400).json({ error: 'O custo total precisa ser positivo e estar dentro do limite permitido para a meta.' });
  }
  const payments: { amountCents: number; dueDate: string; label: string }[] = [];
  if (kind === 'payables') {
    if (!isValidDateString(dueDate)) return res.status(400).json({ error: 'Informe uma data de vencimento válida.' });
    if (costs.downPaymentCents > 0) payments.push({ amountCents: costs.downPaymentCents, dueDate, label: 'Entrada' });
    costs.installmentAmounts.forEach((amountCents, index) => {
      if (amountCents > 0) payments.push({
        amountCents, dueDate: planningDate(dueDate, index + Number(costs.downPaymentCents > 0)),
        label: `Parcela ${index + 1}/${option.installments}`,
      });
    });
    if (payments.some(payment => !isValidDateString(payment.dueDate) || payment.amountCents > 100_000_000_000)) {
      return res.status(400).json({ error: 'Confira as datas e os limites de valor das parcelas.' });
    }
  }

  const visibility = ctx.spaceId ? 'shared' : 'personal';
  const next = db.writeAtomically(() => {
    const recordIds: string[] = [];
    if (kind === 'goal') {
      const goal = db.createCaixinha(ctx.user.id, {
        name: option.name, institution: '', currentBalanceCents: 0, targetAmountCents: costs.totalCents,
        lastUpdateDate: getSaoPauloDateString(), yieldRule: 'fixed', fixedAnnualRate: 0, cdiPercentage: 0,
        visibility, spaceId: ctx.spaceId, notes: `Comparador: ${current.name}`,
      });
      recordIds.push(goal.id);
    } else {
      payments.forEach(payment => {
        const result = db.createTransactionDetailed(ctx.user.id, {
          description: `${option.name} · ${payment.label}`, amountCents: payment.amountCents, dueDate: payment.dueDate,
          type: 'expense', status: 'pending', accountId: '', categoryId: '',
          spaceId: ctx.spaceId, visibility, paidByUserId: ctx.user.id, splitType: 'equal', splitUserPercent: 50,
          notes: `Comparador: ${current.name}`,
        });
        if (!result.data) throw new Error('Não foi possível gravar as contas a pagar.');
        recordIds.push(result.data.id);
      });
    }
    const updated: ComparatorRecord = { ...current, revision: current.revision + 1, decision: { kind, optionId: option.id, recordIds } };
    db.saveComparator(ctx.user.id, updated);
    return updated;
  });
  return res.status(201).json({ comparator: view(next) });
});
