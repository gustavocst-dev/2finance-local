/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo } from 'react';
import { Home, AlertCircle, CheckCircle2, TrendingDown, ChevronRight } from 'lucide-react';
import { Transaction, MonthSummary } from '../types/finance';
import { formatCentsToBRL } from '../utils/currency';

interface HousingGaugeCardProps {
  transactions: Transaction[];
  summary: MonthSummary | null;
  onNavigateToTransactions?: (filterType?: 'all' | 'pending' | 'overdue' | 'paid', categoryId?: string) => void;
  hideBalances?: boolean;
}

export const HousingGaugeCard: React.FC<HousingGaugeCardProps> = ({
  transactions,
  summary,
  onNavigateToTransactions,
  hideBalances = false,
}) => {
  const displayMoney = (cents: number) => {
    if (hideBalances) return '••••••';
    return formatCentsToBRL(cents);
  };

  // Filtra despesas de moradia/habitação
  const housingTransactions = useMemo(() => {
    return transactions.filter((t) => {
      if (t.type !== 'expense') return false;
      const cat = (t.categoryName || '').toLowerCase();
      const desc = t.description.toLowerCase();
      return (
        cat.includes('moradia') ||
        cat.includes('casa') ||
        cat.includes('habita') ||
        desc.includes('aluguel') ||
        desc.includes('condom') ||
        desc.includes('luz') ||
        desc.includes('energia') ||
        desc.includes('água') ||
        desc.includes('agua') ||
        desc.includes('gás') ||
        desc.includes('gas') ||
        desc.includes('internet') ||
        desc.includes('iptu')
      );
    });
  }, [transactions]);

  const totalHousingCents = housingTransactions.reduce((acc, t) => acc + t.amountCents, 0);

  const totalIncome = Math.max(
    (summary?.totalIncomeReceivedCents || 0) + (summary?.totalIncomePendingCents || 0),
    1
  );

  const commitmentPct = Math.min(100, Math.round((totalHousingCents / totalIncome) * 100));

  // Limite recomendado clássico da regra 50-30-20 para moradia é até 30% da renda líquida
  const isHealthy = commitmentPct <= 30;
  const isWarning = commitmentPct > 30 && commitmentPct <= 40;
  const isCritical = commitmentPct > 40;

  const statusColor = isHealthy
    ? '#10B981' // Verde
    : isWarning
    ? '#F59E0B' // Âmbar
    : '#EF4444'; // Vermelho

  const statusLabel = isHealthy
    ? 'Comprometimento Saudável (≤ 30%)'
    : isWarning
    ? 'Atenção aos Custos Fixos (30-40%)'
    : 'Alto Comprometimento (> 40%)';

  return (
    <div className="motion-card bg-app-surface border border-app-border rounded-3xl p-5 sm:p-6 shadow-sm space-y-4">
      {/* Topo do Card */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-app-highlight text-app-accent flex items-center justify-center">
            <Home className="w-4 h-4 stroke-[2.5]" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-app-text dark:text-white">
              Custos de Moradia
            </h2>
            <p className="text-[11px] text-app-muted">
              Índice de comprometimento da renda
            </p>
          </div>
        </div>

        <div className="text-right">
          <div className="text-base font-extrabold text-app-text dark:text-white num-tabular">
            {displayMoney(totalHousingCents)}
          </div>
          <div
            className="text-[10px] font-bold num-tabular"
            style={{ color: statusColor }}
          >
            {commitmentPct}% da renda
          </div>
        </div>
      </div>

      {/* Medidor Visual com Barra de Progresso e Marcador 30% */}
      <div className="p-3.5 rounded-2xl bg-app-canvas border border-app-border space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-app-text dark:text-slate-300 text-[11px]">
            {statusLabel}
          </span>
          <span className="text-[10px] text-slate-400 font-medium">
            Teto ideal: 30%
          </span>
        </div>

        {/* Barra de Medidor */}
        <div className="relative w-full h-3 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
          <div
            style={{
              width: `${Math.min(commitmentPct, 100)}%`,
              backgroundColor: statusColor,
            }}
            className="h-full rounded-full transition-all duration-500"
          />
          {/* Linha pontilhada no 30% */}
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-slate-500 dark:bg-slate-400 z-10"
            style={{ left: '30%' }}
            title="Limite recomendado: 30%"
          />
        </div>

        <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono">
          <span>0%</span>
          <span>30% (Ideal)</span>
          <span>50%+</span>
        </div>
      </div>

      {/* Maiores Itens de Moradia */}
      <div className="space-y-1.5 pt-1">
        <div className="text-[11px] font-bold text-app-muted uppercase tracking-wider">
          Principais Contas Habitacionais
        </div>

        {housingTransactions.length === 0 ? (
          <div className="py-2 text-center text-app-muted text-xs">
            Nenhum custo de moradia lançado neste mês.
          </div>
        ) : (
          <div className="divide-y divide-[#E4E9F2]/60 dark:divide-[#1E293B]">
            {housingTransactions.slice(0, 4).map((t) => (
              <div key={t.id} className="py-1.5 flex items-center justify-between text-xs">
                <span className="font-medium text-app-text dark:text-slate-200 truncate">
                  {t.description}
                </span>
                <span className="font-bold text-app-text dark:text-white num-tabular shrink-0">
                  {displayMoney(t.amountCents)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
