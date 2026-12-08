/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  ChevronRight,
  AlertTriangle,
  Check,
  CalendarDays,
} from 'lucide-react';
import { Transaction } from '../types/finance';
import { formatCentsToBRL } from '../utils/currency';
import { formatDateToBR, formatFriendlyDate, isOverdue } from '../utils/date';

interface DueDatesRulerProps {
  transactions: Transaction[];
  currentMonth: string;
  onTogglePaid?: (id: string) => Promise<void>;
  onNavigateToTransactions?: (filterType?: 'all' | 'pending' | 'overdue' | 'paid') => void;
  hideBalances?: boolean;
}

export const DueDatesRuler: React.FC<DueDatesRulerProps> = ({
  transactions,
  currentMonth,
  onTogglePaid,
  onNavigateToTransactions,
  hideBalances = false,
}) => {
  // Filtra todas as despesas pendentes do mês
  const pendingExpenses = useMemo(() => {
    return transactions
      .filter((t) => t.type === 'expense' && t.status === 'pending')
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [transactions]);

  // Agrupa contas por dia do mês
  const daysWithBills = useMemo(() => {
    const map = new Map<string, Transaction[]>();

    pendingExpenses.forEach((t) => {
      const day = t.dueDate.split('-')[2];
      if (!map.has(day)) {
        map.set(day, []);
      }
      map.get(day)!.push(t);
    });

    // Ordena os dias numericamente
    return Array.from(map.entries()).sort(([a], [b]) => Number(a) - Number(b));
  }, [pendingExpenses]);

  // Dia ativo selecionado (inicializa com o primeiro dia que tiver conta ou 'all')
  const [selectedDay, setSelectedDay] = useState<string>('all');
  const [processingId, setProcessingId] = useState<string | null>(null);

  // Contas a exibir com base no dia ativo
  const displayedBills = useMemo(() => {
    if (selectedDay === 'all') {
      return pendingExpenses;
    }
    return pendingExpenses.filter((t) => t.dueDate.split('-')[2] === selectedDay);
  }, [pendingExpenses, selectedDay]);

  const displayMoney = (cents: number) => {
    if (hideBalances) return '••••••';
    return formatCentsToBRL(cents);
  };

  const handleToggle = async (id: string) => {
    if (!onTogglePaid) return;
    setProcessingId(id);
    try {
      await onTogglePaid(id);
    } finally {
      setProcessingId(null);
    }
  };

  const getDayOfWeekAbbr = (dayStr: string) => {
    const [y, m] = currentMonth.split('-').map(Number);
    const date = new Date(y, m - 1, Number(dayStr));
    const days = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    return days[date.getDay()];
  };

  return (
    <div className="motion-card bg-app-surface border border-app-border rounded-3xl p-5 sm:p-6 shadow-sm space-y-4">
      {/* Topo do Widget */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center">
            <Clock className="w-4 h-4 stroke-[2.5]" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-app-text dark:text-white">
              Próximos Vencimentos
            </h2>
            <p className="text-[11px] text-app-muted">
              Contas a pagar nos próximos dias
            </p>
          </div>
        </div>

        <button
          onClick={() => onNavigateToTransactions?.('pending')}
          className="text-xs font-semibold text-app-accent hover:underline flex items-center gap-1"
        >
          <span>Ver todas ({pendingExpenses.length})</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {pendingExpenses.length === 0 ? (
        <div className="py-10 text-center text-app-muted text-xs">
          <CheckCircle2 className="w-7 h-7 text-app-positive mx-auto mb-2 opacity-80" />
          <p className="font-semibold text-slate-800 dark:text-slate-200">
            Tudo em dia!
          </p>
          <p className="text-[11px] mt-0.5">
            Nenhuma conta pendente para este período.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Régua Horizontal de Dias do Calendário */}
          <div className="flex items-center gap-2 overflow-x-auto pb-2 pt-1 scrollbar-thin">
            {/* Botão Ver Todas */}
            <button
              onClick={() => setSelectedDay('all')}
              className={`flex flex-col items-center justify-center min-w-[56px] py-2 px-2.5 rounded-2xl border text-center transition-all shrink-0 ${
                selectedDay === 'all'
                  ? 'bg-brand-petrol text-white border-app-accent shadow-md shadow-brand-petrol/25'
                  : 'bg-app-canvas border-app-border text-app-muted hover:border-app-accent/50'
              }`}
            >
              <CalendarDays className="w-4 h-4 mb-0.5" />
              <span className="text-[11px] font-bold">Todas</span>
              <span className="text-[10px] opacity-80 num-tabular">
                {pendingExpenses.length}
              </span>
            </button>

            {/* Badges de cada Dia com Vencimento */}
            {daysWithBills.map(([day, bills]) => {
              const isSelected = selectedDay === day;
              const hasOverdue = bills.some((b) => isOverdue(b.dueDate, b.status));
              const dayOfWeek = getDayOfWeekAbbr(day);

              return (
                <button
                  key={day}
                  onClick={() => setSelectedDay(day)}
                  className={`relative flex flex-col items-center justify-center min-w-[62px] py-2 px-2.5 rounded-2xl border text-center transition-all shrink-0 ${
                    isSelected
                      ? 'bg-brand-petrol text-white border-app-accent shadow-md shadow-brand-petrol/30 scale-105 z-10'
                      : hasOverdue
                      ? 'bg-rose-50 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/40 text-rose-600 dark:text-rose-400 hover:border-rose-400'
                      : 'bg-app-canvas border-app-border text-app-text dark:text-slate-200 hover:border-app-accent/50'
                  }`}
                >
                  <span
                    className={`text-[10px] font-semibold uppercase tracking-wider ${
                      isSelected
                        ? 'text-white/80'
                        : hasOverdue
                        ? 'text-rose-500 font-bold'
                        : 'text-app-muted'
                    }`}
                  >
                    {dayOfWeek}
                  </span>

                  <span className="text-base font-extrabold num-tabular leading-tight my-0.5">
                    {day}
                  </span>

                  <span
                    className={`text-[10px] font-bold num-tabular px-1.5 py-0.2 rounded-full ${
                      isSelected
                        ? 'bg-white/20 text-white'
                        : hasOverdue
                        ? 'bg-rose-200 dark:bg-rose-900/60 text-rose-700 dark:text-rose-200'
                        : 'bg-slate-200 dark:bg-slate-800 text-app-muted dark:text-slate-300'
                    }`}
                  >
                    {bills.length} {bills.length === 1 ? 'conta' : 'contas'}
                  </span>

                  {hasOverdue && !isSelected && (
                    <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-white dark:ring-[#101827]" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Lista das Contas do Dia Selecionado com Ação de Baixa */}
          <div className="divide-y divide-app-border pt-1">
            {displayedBills.map((tx) => {
              const overdue = isOverdue(tx.dueDate, tx.status);
              const isBusy = processingId === tx.id;

              return (
                <div
                  key={tx.id}
                  className="py-3 flex items-center justify-between gap-3 text-xs hover:bg-slate-50/50 dark:hover:bg-slate-800/20 px-1 rounded-xl transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {/* Botão de Checkbox para Dar Baixa */}
                    <button
                      onClick={() => handleToggle(tx.id)}
                      disabled={isBusy}
                      title="Marcar como Pago"
                      className={`w-7 h-7 rounded-xl border flex items-center justify-center transition-all shrink-0 ${
                        isBusy
                          ? 'opacity-50 cursor-wait bg-slate-100'
                          : 'border-slate-300 dark:border-slate-700 hover:border-[#10B981] hover:bg-[#10B981]/10 text-slate-400 hover:text-app-positive'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    </button>

                    <div className="min-w-0">
                      <div className="font-bold text-app-text dark:text-white truncate">
                        {tx.description}
                      </div>
                      <div className="text-[11px] text-app-muted flex items-center gap-1.5 mt-0.5">
                        <span className="font-medium text-app-accent">{tx.categoryName || 'Geral'}</span>
                        <span>·</span>
                        <span className={overdue ? 'text-rose-600 dark:text-rose-400 font-bold' : ''}>
                          {overdue ? 'Venceu em' : 'Vence em'} {formatDateToBR(tx.dueDate)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="font-extrabold num-tabular text-app-text dark:text-white">
                      {displayMoney(tx.amountCents)}
                    </span>

                    {onTogglePaid && (
                      <button
                        onClick={() => handleToggle(tx.id)}
                        disabled={isBusy}
                        className="px-2.5 py-1 text-[11px] font-bold text-app-positive bg-[#10B981]/10 hover:bg-[#10B981]/20 rounded-xl transition-colors"
                      >
                        Pagar
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
