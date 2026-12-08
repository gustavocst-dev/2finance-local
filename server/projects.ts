import { db, getSaoPauloDateString, type TransactionEntity } from './db.js';
import type { PlanningRecord } from '../src/types/planning.js';
import type { ProjectExpense, ProjectExpenseView, ProjectSettings, ProjectView } from '../src/types/projects.js';

export interface ProjectScope {
  userId: string;
  spaceId: string | null;
  memberIds: string[];
}

export function projectScope(userId: string, shared: boolean): ProjectScope | null {
  if (!shared) return { userId, spaceId: null, memberIds: [userId] };
  const space = db.getSpaceForUser(userId);
  if (space?.status !== 'active' || !space.partnerId) return null;
  return { userId, spaceId: space.id, memberIds: [space.creatorId, space.partnerId] };
}

export function projectPlans(scope: ProjectScope) {
  return db.getPlans(scope.userId, scope.spaceId).filter(plan => plan.type !== 'property' && !plan.project?.deleted);
}

export function projectMembers(scope: ProjectScope) {
  return scope.memberIds.map(id => ({ id, name: db.getUserById(id)?.name ?? 'Participante' }));
}

export function projectTransactions(scope: ProjectScope) {
  const transactions = db.getTransactions(scope.userId, undefined, scope.spaceId, scope.spaceId ? 'shared' : 'me');
  return transactions.filter(tx => tx.type === 'expense' && (scope.spaceId || tx.visibility === 'personal'));
}

export function projectCaixinhas(scope: ProjectScope) {
  return db.getCaixinhas(scope.userId, scope.spaceId, scope.spaceId ? 'shared' : 'me')
    .filter(item => scope.spaceId || item.visibility === 'personal');
}

export function projectSettings(plan: PlanningRecord): ProjectSettings {
  return plan.project ?? {
    origin: 'legacy', revision: 0, status: 'planning',
    icon: plan.type === 'wedding' ? 'wedding' : plan.type === 'trip' ? 'travel' : 'goal',
    responsibleIds: [plan.ownerId], firstShareCents: null, savingsGoalCents: null,
    savingsIds: [], savingsHistory: [], expenses: [],
  };
}

export function splitExpense(amount: number, share: number | null, budget: number) {
  const ratio = share === null || budget === 0 ? 0.5 : share / budget;
  return Math.round(amount * ratio);
}

function monthIndex(month: string) {
  const [year, number] = month.split('-').map(Number);
  return year * 12 + number - 1;
}

function monthAt(index: number) {
  if (index < 0 || index >= 120_000) return null;
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String(index % 12 + 1).padStart(2, '0')}`;
}

function sum(items: TransactionEntity[]) {
  return items.reduce((total, item) => total + item.amountCents, 0);
}

export function expenseView(expense: ProjectExpense, byId: Map<string, TransactionEntity>): ProjectExpenseView {
  const { transactionIds, installmentPlans = [], generatedTransactionIds = [], ...details } = expense;
  const transactions = transactionIds.flatMap(id => {
    const tx = byId.get(id);
    return tx ? [tx] : [];
  }).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const paidCents = sum(transactions.filter(tx => tx.status === 'paid'));
  const scheduledCents = sum(transactions.filter(tx => tx.status === 'pending'));
  const contractualCents = expense.contractedDate ? expense.amountCents : 0;
  const unallocatedCents = Math.max(0, contractualCents - paidCents - scheduledCents);
  const reserved = installmentPlans.reduce((total, item) => total + (item.scheduled ? 0 : item.amountCents), 0);
  return {
    ...details, transactions, installmentPlans, generatedTransactionIds,
    hasLinkedHistory: transactionIds.length > 0, paidCents, scheduledCents, unallocatedCents,
    freeToScheduleCents: Math.max(0, expense.amountCents - paidCents - scheduledCents - reserved),
    overScheduledCents: Math.max(0, paidCents + scheduledCents - contractualCents),
    remainingCents: scheduledCents + unallocatedCents,
  };
}

export function projectView(plan: PlanningRecord, scope: ProjectScope, today = getSaoPauloDateString(),
  transactions = projectTransactions(scope), caixinhas = projectCaixinhas(scope)): ProjectView {
  const settings = projectSettings(plan);
  const byId = new Map(transactions.map(tx => [tx.id, tx]));
  const legacyTransactions = [...new Set(plan.links.map(link => link.transactionId))].flatMap(id => {
    const tx = byId.get(id);
    return tx ? [tx] : [];
  });
  const expenses = settings.expenses.map(expense => expenseView(expense, byId));
  const legacyPending = sum(legacyTransactions.filter(tx => tx.status === 'pending'));
  const contracted = sum(legacyTransactions) + expenses.reduce((total, expense) =>
    total + (expense.contractedDate ? expense.amountCents : 0), 0);
  const allTransactions = [...legacyTransactions, ...expenses.flatMap(expense => expense.transactions)];
  const paid = allTransactions.filter(tx => tx.status === 'paid');
  const paidCents = sum(paid);
  const savedCents = caixinhas.reduce((total, item) =>
    total + (settings.savingsIds.includes(item.id) ? item.currentBalanceCents : 0), 0);
  const savingsGoalCents = settings.savingsGoalCents ?? plan.budgetCents;
  const savingsGapCents = Math.max(0, savingsGoalCents - savedCents);
  const currentMonth = today.slice(0, 7);
  const timeline = settings.savingsHistory.filter(point => point.month < currentMonth);
  const savingsHistory = settings.savingsIds.length
    ? [...timeline, { month: currentMonth, amountCents: savedCents }]
    : settings.savingsHistory;
  const sample = timeline.find(point => !settings.savingsBasisMonth || point.month >= settings.savingsBasisMonth);
  const elapsed = sample ? monthIndex(currentMonth) - monthIndex(sample.month) : 0;
  const pace = sample && elapsed > 0 ? (savedCents - sample.amountCents) / elapsed : 0;
  const monthsToDeadline = plan.endDate >= today ? monthIndex(plan.endDate.slice(0, 7)) - monthIndex(currentMonth) + 1 : 0;
  const firstShare = splitExpense(plan.budgetCents, settings.firstShareCents, plan.budgetCents);
  const undatedCents = expenses.reduce((total, expense) => total + expense.unallocatedCents, 0);
  return {
    id: plan.id, name: plan.name, type: plan.type, description: plan.description, coverUrl: plan.coverUrl,
    startDate: plan.startDate, endDate: plan.endDate, revision: settings.revision,
    status: settings.status, icon: settings.icon, responsibleIds: settings.responsibleIds,
    firstShareCents: settings.firstShareCents, savingsGoalOverride: settings.savingsGoalCents,
    savingsIds: settings.savingsIds, savingsHistory, expenses, legacyTransactions,
    legacy: settings.origin === 'legacy',
    hasLegacyDetails: !!(plan.vendors.length || plan.businessEntries.length || plan.documentUrl || plan.terms ||
      plan.address || plan.institution || plan.downPaymentCents),
    canDelete: plan.ownerId === scope.userId,
    contributions: projectMembers(scope).map(({ id, name }, index) => ({
      id, name, shareCents: scope.spaceId ? (index === 0 ? firstShare : plan.budgetCents - firstShare) : plan.budgetCents,
      paidCents: sum(paid.filter(tx => (tx.paidByUserId ?? tx.userId) === id)),
    })),
    summary: {
      plannedCents: plan.budgetCents, contractedCents: contracted, paidCents, undatedCents,
      pendingCents: legacyPending + expenses.reduce((total, expense) => total + expense.remainingCents, 0),
      overScheduledCents: expenses.reduce((total, expense) => total + expense.overScheduledCents, 0),
      savedCents, savingsGoalCents, savingsGapCents,
      monthlyNeededCents: savingsGapCents === 0 ? 0 : monthsToDeadline > 0 ? Math.ceil(savingsGapCents / monthsToDeadline) : null,
      projectedMonth: savingsGapCents === 0 ? currentMonth : pace > 0
        ? monthAt(monthIndex(currentMonth) + Math.ceil(savingsGapCents / pace)) : null,
    },
  };
}
