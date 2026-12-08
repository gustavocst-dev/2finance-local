import type { Transaction } from './finance.js';
import type { PlanningRecord } from './planning.js';

export const PROJECT_STATES = {
  planning: 'Planejamento',
  active: 'Em andamento',
  completed: 'Concluído',
  cancelled: 'Cancelado',
} as const;

export const PROJECT_ICONS = {
  goal: 'Objetivo', wedding: 'Casamento', travel: 'Viagem', home: 'Casa', tools: 'Reforma e equipamentos',
} as const;

export const PROJECT_METHODS = {
  undefined: 'A definir', pix: 'Pix', card: 'Cartão', boleto: 'Boleto', transfer: 'Transferência', cash: 'Dinheiro', other: 'Outro',
} as const;

export const PROJECT_FREQUENCIES = {
  custom: 'Datas específicas', monthly: 'Mensal', annual: 'Anual', once: 'Pagamento único',
} as const;

export interface ProjectInstallmentPlan {
  id: string;
  name: string;
  amountCents: number;
  count: number;
  firstMonth: string;
  lastMonth: string;
  scheduled?: boolean;
}

export interface ProjectExpense {
  id: string;
  description: string;
  categoryId: string;
  vendor: string;
  contractedDate: string;
  amountCents: number;
  method: keyof typeof PROJECT_METHODS;
  frequency: keyof typeof PROJECT_FREQUENCIES;
  transactionIds: string[];
  generatedTransactionIds?: string[];
  installmentPlans?: ProjectInstallmentPlan[];
}

export interface ProjectSettings {
  origin: 'legacy' | 'project';
  revision: number;
  status: keyof typeof PROJECT_STATES;
  icon: keyof typeof PROJECT_ICONS;
  responsibleIds: string[];
  firstShareCents: number | null;
  savingsGoalCents: number | null;
  savingsIds: string[];
  savingsHistory: { month: string; amountCents: number }[];
  savingsBasisMonth?: string;
  expenses: ProjectExpense[];
  deleted?: boolean;
  lastPaymentRequest?: string;
}

export type ProjectExpenseView = Omit<ProjectExpense, 'transactionIds' | 'installmentPlans' | 'generatedTransactionIds'> & {
  transactions: Transaction[];
  installmentPlans: ProjectInstallmentPlan[];
  generatedTransactionIds: string[];
  hasLinkedHistory: boolean;
  freeToScheduleCents: number;
  scheduledCents: number;
  paidCents: number;
  overScheduledCents: number;
  unallocatedCents: number;
  remainingCents: number;
};

export interface ProjectSummary {
  plannedCents: number;
  contractedCents: number;
  paidCents: number;
  pendingCents: number;
  undatedCents: number;
  overScheduledCents: number;
  savedCents: number;
  savingsGoalCents: number;
  savingsGapCents: number;
  monthlyNeededCents: number | null;
  projectedMonth: string | null;
}

export interface ProjectCard {
  id: string;
  name: string;
  type: PlanningRecord['type'];
  endDate: string;
  status: ProjectSettings['status'];
  icon: ProjectSettings['icon'];
  coverUrl: string;
  summary: ProjectSummary;
}

export interface ProjectView extends ProjectCard {
  revision: number;
  description: string;
  startDate: string;
  savingsGoalOverride: number | null;
  firstShareCents: number | null;
  responsibleIds: string[];
  savingsIds: string[];
  savingsHistory: ProjectSettings['savingsHistory'];
  expenses: ProjectExpenseView[];
  legacyTransactions: Transaction[];
  legacy: boolean;
  hasLegacyDetails: boolean;
  contributions: { id: string; name: string; shareCents: number; paidCents: number }[];
  canDelete: boolean;
}

export interface ProjectOptions {
  members: { id: string; name: string }[];
  caixinhas: { id: string; name: string; currentBalanceCents: number }[];
  transactions: Transaction[];
  today: string;
}
