/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Eye,
  EyeOff,
  Plus,
  Sparkles,
  PiggyBank,
  Landmark,
  ChevronRight,
  AlertTriangle,
  Clock,
  CheckCircle2,
  Calendar,
  HeartHandshake,
} from 'lucide-react';
import {
  BudgetComparison,
  Caixinha,
  CoupleBalanceSummary,
  FinancialAccount,
  MarketRates,
  MonthSummary,
  Transaction,
} from '../types/finance';
import { formatCentsToBRL } from '../utils/currency';
import { formatDateToBR, formatFriendlyDate, formatMonthName, isOverdue } from '../utils/date';
import { useAuth } from '../context/AuthContext';
import { MonthSelector } from './MonthSelector';
import { HeroForecastCard } from './HeroForecastCard';
import { CreditCardWidget } from './CreditCardWidget';
import { DueDatesRuler } from './DueDatesRuler';
import { CoupleSplitWidget } from './CoupleSplitWidget';
import { HousingGaugeCard } from './HousingGaugeCard';
import { ProjectTrackerCard } from './ProjectTrackerCard';

interface DashboardViewProps {
  summary: MonthSummary | null;
  budgetComparison: BudgetComparison[];
  coupleBalance: CoupleBalanceSummary | null;
  marketRates: MarketRates | null;
  transactions?: Transaction[];
  caixinhas?: Caixinha[];
  accounts?: FinancialAccount[];
  currentMonth: string;
  onMonthChange: (month: string) => void;
  onNavigateToTransactions: (filterType?: 'all' | 'pending' | 'overdue' | 'paid', categoryId?: string) => void;
  onNavigateToPlan: (subTab?: 'budget' | 'caixinhas') => void;
  onNavigateToMore: () => void;
  onOpenNewTransaction: (type?: 'income' | 'expense') => void;
  onOpenAssistant: () => void;
  onTogglePaid?: (id: string) => Promise<void>;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  summary,
  budgetComparison,
  coupleBalance,
  marketRates,
  transactions = [],
  caixinhas = [],
  accounts = [],
  currentMonth,
  onMonthChange,
  onNavigateToTransactions,
  onNavigateToPlan,
  onNavigateToMore,
  onOpenNewTransaction,
  onOpenAssistant,
  onTogglePaid,
}) => {
  const { viewMode, space, user } = useAuth();
  const [hideBalances, setHideBalances] = useState(() => {
    try {
      return localStorage.getItem('2finance_hide_balances') === 'true';
    } catch {
      return false;
    }
  });
  const toggleHideBalances = () => {
    const next = !hideBalances;
    setHideBalances(next);
    try {
      localStorage.setItem('2finance_hide_balances', String(next));
    } catch {}
  };

  if (!summary) {
    return (
      <div className="py-24 text-center text-app-muted text-xs">
        Carregando resumo financeiro...
      </div>
    );
  }

  const firstName = user?.name ? user.name.split(' ')[0] : 'Você';
  const netPositive = summary.netResultCents >= 0;

  // Últimos lançamentos do mês
  const recentTransactions = transactions.slice(0, 5);

  const displayMoney = (cents: number) => {
    if (hideBalances) return '••••••';
    return formatCentsToBRL(cents);
  };

  return (
    <div className="space-y-6 pb-24 lg:pb-12 max-w-7xl mx-auto">
      {/* 1. Saudação do Usuário e Seletor de Período */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-app-text dark:text-white">
            Olá, {firstName}
          </h1>
          <p className="text-xs sm:text-sm text-app-muted mt-0.5">
            {viewMode === 'shared'
              ? 'Resumo do mês no espaço de vocês'
              : 'Resumo do mês no seu espaço'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <MonthSelector
            currentMonth={currentMonth}
            onMonthChange={onMonthChange}
            startMonth={user?.initialMonth}
          />
        </div>
      </div>

      <HeroForecastCard
        summary={summary}
        isEmptyMonth={transactions.length === 0 && summary.totalIncomeReceivedCents + summary.totalIncomePendingCents === 0}
        hideBalances={hideBalances}
        onToggleHideBalances={toggleHideBalances}
        onOpenNewTransaction={onOpenNewTransaction}
        onOpenAssistant={onOpenAssistant}
        onNavigateToPlan={onNavigateToPlan}
        onNavigateToMore={onNavigateToMore}
      />

      {/* Cards Rápidos de Entradas / Saídas / Resultado */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
        {/* Recebido */}
        <button
          type="button"
          onClick={() => onNavigateToTransactions('paid')}
          className="motion-card bg-app-surface border border-app-border rounded-2xl p-4 sm:p-5 shadow-sm hover:border-[#10B981]/50 transition-all text-left"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-app-muted uppercase tracking-wider">
              Recebido
            </span>
            <div className="w-6 h-6 rounded-lg bg-[#10B981]/10 text-app-positive flex items-center justify-center">
              <ArrowDownLeft className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="mt-2 text-lg sm:text-2xl font-bold num-tabular [overflow-wrap:anywhere] text-app-positive">
            +{displayMoney(summary.totalIncomeReceivedCents)}
          </div>
          <div className="mt-1 text-xs text-app-muted break-words">
            {summary.totalIncomePendingCents > 0
              ? `+ ${displayMoney(summary.totalIncomePendingCents)} a receber`
              : 'Nenhuma pendente'}
          </div>
        </button>

        {/* Pago */}
        <button
          type="button"
          onClick={() => onNavigateToTransactions('paid')}
          className="motion-card bg-app-surface border border-app-border rounded-2xl p-4 sm:p-5 shadow-sm hover:border-[#EF4444]/50 transition-all text-left"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-app-muted uppercase tracking-wider">
              Pago
            </span>
            <div className="w-6 h-6 rounded-lg bg-[#EF4444]/10 text-app-negative flex items-center justify-center">
              <ArrowUpRight className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="mt-2 text-lg sm:text-2xl font-bold num-tabular [overflow-wrap:anywhere] text-app-negative">
            -{displayMoney(summary.totalExpensePaidCents)}
          </div>
          <div className="mt-1 text-xs text-app-muted break-words">
            {summary.totalExpensePendingCents > 0
              ? `${displayMoney(summary.totalExpensePendingCents)} pendentes`
              : 'Sem pendências'}
          </div>
        </button>

        {/* Resultado do Mês */}
        <div className="col-span-2 sm:col-span-1 motion-card bg-app-surface border border-app-border rounded-2xl p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-app-muted uppercase tracking-wider">
              Resultado
            </span>
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                netPositive
                  ? 'bg-app-highlight text-app-positive dark:bg-[#10B981]/15'
                  : 'bg-[#EF4444]/15 text-app-negative'
              }`}
            >
              {netPositive ? 'Sobrou' : 'Faltou'}
            </span>
          </div>
          <div
            className={`mt-2 text-lg sm:text-2xl font-bold num-tabular [overflow-wrap:anywhere] ${
              netPositive ? 'text-app-positive' : 'text-app-negative'
            }`}
          >
            {displayMoney(summary.netResultCents)}
          </div>
          <div className="mt-1 text-xs text-app-muted break-words">
            Previsto: {displayMoney(summary.forecastBalanceCents)}
          </div>
        </div>
      </div>

      {/* Grid Responsivo Principal: 2 Colunas Balanceadas no Desktop, 1 Coluna no Mobile */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* ==================== COLUNA 1 ==================== */}
        <div className="space-y-6">
          {/* Widget 4: Próximos Vencimentos com Régua Horizontal de Dias */}
          <DueDatesRuler
            transactions={transactions}
            currentMonth={currentMonth}
            onTogglePaid={onTogglePaid}
            onNavigateToTransactions={onNavigateToTransactions}
            hideBalances={hideBalances}
          />

          {/* Card 5A: Comprometimento de Moradia */}
          <HousingGaugeCard
            transactions={transactions}
            summary={summary}
            onNavigateToTransactions={onNavigateToTransactions}
            hideBalances={hideBalances}
          />
        </div>

        {/* ==================== COLUNA 2 ==================== */}
        <div className="space-y-6">
          {/* Widget 3: Cartões de Crédito com Mockup Black Card e Timeline de Faturas */}
          <CreditCardWidget
            transactions={transactions}
            accounts={accounts}
            currentMonth={currentMonth}
            onNavigateToTransactions={onNavigateToTransactions}
            hideBalances={hideBalances}
          />

          {/* Widget 2: Divisão da Casa / Nosso Espaço (Casal) */}
          <CoupleSplitWidget
            coupleBalance={coupleBalance}
            transactions={transactions}
            onNavigateToTransactions={onNavigateToTransactions}
            hideBalances={hideBalances}
          />

          {/* Card 5B: Projetos Especiais / Obra */}
          <ProjectTrackerCard
            caixinhas={caixinhas}
            onNavigateToPlan={onNavigateToPlan}
            hideBalances={hideBalances}
          />
        </div>
      </div>

      {/* Seção Inferior: Últimos Lançamentos e Resumo do Orçamento */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Resumo do Orçamento */}
        <div className="motion-card bg-app-surface border border-app-border rounded-3xl p-5 sm:p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-app-text dark:text-white">
              Resumo do Orçamento por Categoria
            </h2>
            <button
              onClick={() => onNavigateToPlan('budget')}
              className="text-xs font-semibold text-app-accent hover:underline flex items-center gap-1"
            >
              <span>Ajustar tetos</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {budgetComparison.length === 0 ? (
            <div className="py-8 text-center text-app-muted text-xs">
              Nenhum teto de gastos definido para este mês.
            </div>
          ) : (
            <div className="space-y-3">
              {budgetComparison.slice(0, 4).map((b) => {
                const isOver = b.percentageUsed > 100;
                const isNear = b.percentageUsed >= 80 && !isOver;

                return (
                  <div key={b.categoryId} className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-app-text dark:text-slate-200">
                        {b.categoryName}
                      </span>
                      <div className="num-tabular text-[11px]">
                        <span className="font-bold text-app-text dark:text-white">
                          {formatCentsToBRL(b.realizedAmountCents)}
                        </span>
                        <span className="text-app-muted">
                          {' '}/ {formatCentsToBRL(b.plannedAmountCents)}
                        </span>
                        <span
                          className={`ml-1.5 font-bold ${
                            isOver ? 'text-app-negative' : isNear ? 'text-app-warning' : 'text-app-positive'
                          }`}
                        >
                          ({b.percentageUsed}%)
                        </span>
                      </div>
                    </div>

                    <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          isOver ? 'bg-[#EF4444]' : isNear ? 'bg-[#F59E0B]' : 'bg-brand-petrol'
                        }`}
                        style={{ width: `${Math.min(b.percentageUsed, 100)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Últimos Lançamentos Realizados */}
        <div className="motion-card bg-app-surface border border-app-border rounded-3xl p-5 sm:p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-app-text dark:text-white">
              Últimos Lançamentos
            </h2>
            <button
              onClick={() => onNavigateToTransactions('all')}
              className="text-xs font-semibold text-app-accent hover:underline flex items-center gap-1"
            >
              <span>Ver extrato completo</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {recentTransactions.length === 0 ? (
            <div className="py-8 text-center text-app-muted text-xs space-y-2">
              <p>Nenhum lançamento registrado para este mês.</p>
            </div>
          ) : (
            <div className="divide-y divide-app-border">
              {recentTransactions.map((tx) => {
                const isIncome = tx.type === 'income';
                const isPaid = tx.status === 'paid' || tx.status === 'received';
                const statusLabel = isPaid
                  ? isIncome
                    ? 'Recebido'
                    : 'Pago'
                  : 'Pendente';

                return (
                  <div key={tx.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ${
                          isIncome
                            ? 'bg-[#10B981]/10 text-app-positive'
                            : 'bg-[#EF4444]/10 text-app-negative'
                        }`}
                      >
                        {isIncome ? (
                          <ArrowDownLeft className="w-3.5 h-3.5" />
                        ) : (
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-app-text dark:text-white truncate">
                          {tx.description}
                        </div>
                        <div className="text-[11px] text-app-muted flex items-center gap-1.5 mt-0.5">
                          <span>{tx.categoryName || 'Geral'}</span>
                          <span>·</span>
                          <span>{formatFriendlyDate(tx.dueDate)}</span>
                          <span>·</span>
                          <span
                            className={`font-semibold ${
                              isPaid ? 'text-app-positive' : 'text-app-warning'
                            }`}
                          >
                            {statusLabel}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div
                      className={`font-bold num-tabular shrink-0 ${
                        isIncome ? 'text-app-positive' : 'text-app-text dark:text-white'
                      }`}
                    >
                      {isIncome ? '+' : '-'}
                      {displayMoney(tx.amountCents)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
