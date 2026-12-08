/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface User {
  id: string;
  name: string;
  username?: string; // @usuario único
  email: string;
  googleLinked?: boolean;
  initialMonth?: string; // YYYY-MM do início do histórico
  createdAt: string;
}

export interface CategoryPreferenceRule {
  id: string;
  userId: string;
  keyword: string;
  categoryId: string;
  categoryName?: string;
  createdAt: string;
}

export interface Space {
  id: string;
  name: string;
  creatorId: string;
  partnerId?: string | null;
  partnerName?: string | null;
  inviteCode?: string;
  inviteExpiresAt?: string | null;
  status: 'active' | 'pending' | 'unlinked';
  createdAt: string;
}

export type ViewSpaceMode = 'me' | 'shared';

export type AccountType = 'checking' | 'wallet' | 'savings' | 'investment';

export interface FinancialAccount {
  id: string;
  userId: string;
  name: string;
  institution: string;
  type: AccountType;
  initialBalanceCents: number;
  currentBalanceCents: number;
  color: string;
  isDefault?: boolean;
  createdAt: string;
}

export type CategoryType = 'income' | 'expense';

export interface Category {
  id: string;
  userId: string;
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
  isDefault?: boolean;
}

export type TransactionType = 'income' | 'expense' | 'transfer';
export type TransactionStatus = 'pending' | 'paid' | 'received';
export type VisibilityType = 'personal' | 'shared';
export type SplitType = 'equal' | 'custom';

export interface Transaction {
  id: string;
  userId: string;
  userName?: string;
  spaceId?: string | null;
  description: string;
  amountCents: number; // Armazenado em centavos inteiros (ex: R$ 45,50 = 4550)
  type: TransactionType;
  categoryId: string;
  categoryName?: string;
  categoryColor?: string;
  accountId: string;
  accountName?: string;
  targetAccountId?: string | null; // Usado em transferências
  targetAccountName?: string | null;
  dueDate: string; // YYYY-MM-DD
  paymentDate?: string | null; // YYYY-MM-DD quando realizado
  status: TransactionStatus;
  visibility: VisibilityType;
  paidByUserId?: string;
  paidByUserName?: string;
  splitType?: SplitType;
  splitUserPercent?: number; // Ex: 50 para 50/50
  isRecurring?: boolean;
  installmentNumber?: number; // Ex: 1
  totalInstallments?: number; // Ex: 3
  parentRecurrenceId?: string | null;
  notes?: string;
  createdAt: string;
}

export interface Caixinha {
  id: string;
  userId: string;
  userName?: string;
  spaceId?: string | null;
  name: string;
  institution: string;
  currentBalanceCents: number;
  targetAmountCents?: number;
  lastUpdateDate: string; // YYYY-MM-DD
  yieldRule: 'cdi' | 'fixed';
  cdiPercentage: number; // Ex: 100 para 100% do CDI, 110 para 110%
  fixedAnnualRate?: number;
  visibility: VisibilityType;
  notes?: string;
  createdAt: string;
}

export interface CategoryBudget {
  id: string;
  userId: string;
  spaceId?: string | null;
  month: string; // YYYY-MM
  categoryId: string;
  plannedAmountCents: number;
}

export interface BudgetComparison {
  categoryId: string;
  categoryName: string;
  categoryType: CategoryType;
  categoryColor: string;
  categoryIcon: string;
  plannedAmountCents: number;
  realizedAmountCents: number; // Somente pagas/recebidas
  pendingAmountCents: number; // A pagar/a receber
  differenceCents: number; // Previsto - Realizado
  percentageUsed: number; // % do teto utilizado
}

export interface MarketRates {
  selicMeta: number; // % a.a. do Copom
  cdiAnnual: number; // % a.a. Cetip/B3
  poupancaAnnual: number; // % a.a.
  lastUpdated: string;
  referenceDate: string;
  source: string;
  isOfficial: boolean;
}

export interface MonthSummary {
  month: string;
  totalIncomeReceivedCents: number; // Receitas efetivamente recebidas
  totalExpensePaidCents: number; // Despesas efetivamente pagas
  netResultCents: number; // "Sobrou no mês" = Receitas recebidas - Despesas pagas
  totalIncomePendingCents: number; // Receitas a receber
  totalExpensePendingCents: number; // Despesas a pagar (pendentes)
  totalExpenseOverdueCents: number; // Despesas atrasadas
  pendingBillsCount: number;
  overdueBillsCount: number;
  forecastBalanceCents: number; // Saldo previsto = resultado realizado + pendentes líquidas
  accountsBalanceTotalCents: number; // Saldo de todas as contas financeiras no momento
  caixinhasTotalCents: number; // Dinheiro guardado nas caixinhas
}

export interface CoupleBalanceSummary {
  totalSharedExpenseCents: number;
  user1PaidCents: number;
  user2PaidCents: number;
  user1ShareCents: number;
  user2ShareCents: number;
  differenceCents: number;
  debtorUserId: string | null;
  debtorName: string | null;
  creditorName: string | null;
  transferAmountCents: number;
  settlementText: string;
}
