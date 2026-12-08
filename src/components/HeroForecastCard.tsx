/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Eye,
  EyeOff,
  Plus,
  Sparkles,
  PiggyBank,
  Landmark,
  TrendingUp,
  Percent,
} from 'lucide-react';
import { MonthSummary } from '../types/finance';
import { formatCentsToBRL } from '../utils/currency';

interface HeroForecastCardProps {
  summary: MonthSummary;
  hideBalances: boolean;
  onToggleHideBalances: () => void;
  onOpenNewTransaction: (type?: 'income' | 'expense') => void;
  isEmptyMonth: boolean;
  onOpenAssistant: () => void;
  onNavigateToPlan: (subTab?: 'budget' | 'caixinhas') => void;
  onNavigateToMore: () => void;
}

export const HeroForecastCard: React.FC<HeroForecastCardProps> = ({
  summary,
  isEmptyMonth,
  hideBalances,
  onToggleHideBalances,
  onOpenNewTransaction,
  onOpenAssistant,
  onNavigateToPlan,
  onNavigateToMore,
}) => {
  const [activeSegment, setActiveSegment] = useState<string | null>(null);

  const displayMoney = (cents: number) => {
    if (hideBalances) return '••••••';
    return formatCentsToBRL(cents);
  };

  // Cálculos da Barra Segmentada
  const monthlyIncome = summary.totalIncomeReceivedCents + summary.totalIncomePendingCents;
  const showDistribution = monthlyIncome > 1;
  const totalIncome = Math.max(
    monthlyIncome,
    summary.totalExpensePaidCents + summary.totalExpensePendingCents,
    1
  );

  const costsCents = summary.totalExpensePaidCents;
  const pendingCents = summary.totalExpensePendingCents;
  const reserveCents = Math.max(0, summary.caixinhasTotalCents > 0 ? Math.min(summary.caixinhasTotalCents, Math.round(totalIncome * 0.15)) : 0);
  const freeSalaryCents = Math.max(0, totalIncome - costsCents - pendingCents - reserveCents);

  const costsPct = Math.round((costsCents / totalIncome) * 100);
  const pendingPct = Math.round((pendingCents / totalIncome) * 100);
  const reservePct = Math.round((reserveCents / totalIncome) * 100);
  const freePct = Math.max(0, 100 - costsPct - pendingPct - reservePct);

  const segments = [
    {
      id: 'costs',
      label: 'Já pago',
      cents: costsCents,
      pct: costsPct,
      color: '#F43F5E', // Coral/Rosa Avermelhado
    },
    {
      id: 'pending',
      label: 'A pagar',
      cents: pendingCents,
      pct: pendingPct,
      color: '#F59E0B', // Âmbar
    },
    {
      id: 'reserve',
      label: 'Reserva & Caixinhas',
      cents: reserveCents,
      pct: reservePct,
      color: '#8B5CF6', // Roxo / Índigo
    },
    {
      id: 'free',
      label: 'Saldo Livre',
      cents: freeSalaryCents,
      pct: freePct,
      color: 'var(--color-brand-lime)',
    },
  ];

  return (
    <div className="motion-card forecast-card relative overflow-hidden rounded-3xl text-white p-5 sm:p-7 shadow-lg shadow-brand-ink/10">
      <div className="relative z-10 space-y-5">
        {/* Topo do Hero: Identificação, Olho e Ações Rápidas */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-emerald-50/90 tracking-wide flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-brand-lime" />
                Saldo previsto para o fim do mês
              </span>
              <button
                onClick={onToggleHideBalances}
                className="text-emerald-100/85 hover:text-white transition-colors p-1"
                title={hideBalances ? 'Exibir valores' : 'Ocultar valores'}
                aria-label={hideBalances ? 'Exibir valores' : 'Ocultar valores'}
              >
                {hideBalances ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>

            {isEmptyMonth ? (
              <div className="mt-2 space-y-1">
                <h2 className="text-2xl font-extrabold text-white">Comece seu mês</h2>
                <p className="text-sm text-emerald-50/90">Adicione uma receita ou registre um gasto para acompanhar seu saldo.</p>
              </div>
            ) : (
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mt-1">
              <div className="text-3xl sm:text-5xl font-extrabold num-tabular tracking-tight text-white">
                <span className="motion-value" key={displayMoney(summary.forecastBalanceCents)}>
                  {displayMoney(summary.forecastBalanceCents)}
                </span>
              </div>
              {showDistribution && freePct > 0 && (
                <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-brand-lime/12 text-brand-lime border border-brand-lime/30 text-[11px] font-bold">
                  <TrendingUp className="w-3 h-3" />
                  <span>{freePct}% livre</span>
                </div>
              )}
            </div>
            )}
          </div>

          {/* Atalhos Rápidos no Topo do Hero */}
          <div className="flex flex-wrap items-center gap-2">
            {isEmptyMonth && (
              <button type="button" onClick={() => onOpenNewTransaction('income')} className="px-3.5 py-2 rounded-xl border border-white/30 hover:bg-white/15 text-xs font-bold text-white">Adicionar receita</button>
            )}
            <button
              onClick={() => onOpenNewTransaction('expense')}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/30 text-xs font-bold text-white transition-all active:scale-95"
            >
              <Plus className="w-3.5 h-3.5 stroke-[3]" />
              <span>{isEmptyMonth ? 'Registrar gasto' : 'Lançamento'}</span>
            </button>
            <button
              onClick={onOpenAssistant}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.14] hover:bg-white/20 text-xs font-semibold text-white border border-white/30 transition-colors"
              title="Abrir Assistente 2finance"
              aria-label="Abrir Assistente 2finance"
            >
              <Sparkles className="w-3.5 h-3.5 text-brand-lime" />
              <span>Assistente</span>
            </button>
          </div>
        </div>

        {/* 1. Barra Horizontal Segmentada Multicolorida */}
        {showDistribution && (
        <div className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-emerald-50/90">
            <span className="font-semibold text-[11px] tracking-wide text-emerald-100/85">
              Distribuição do mês
            </span>
            <span className="text-[11px] text-emerald-100/85">
              Receita base: <strong className="text-white num-tabular">{displayMoney(totalIncome)}</strong>
            </span>
          </div>

          <div className="w-full h-3 rounded-full bg-brand-ink/80 p-0.5 border border-white/15 flex gap-1 overflow-hidden">
            {segments.map((s) => {
              const widthPct = Math.max(s.pct, s.cents > 0 ? 4 : 0);
              if (widthPct === 0) return null;
              return (
                <div
                  key={s.id}
                  style={{ width: `${widthPct}%`, backgroundColor: s.color }}
                  onMouseEnter={() => setActiveSegment(s.id)}
                  onMouseLeave={() => setActiveSegment(null)}
                  className={`h-full rounded-sm transition-all duration-300 cursor-pointer hover:brightness-125 ${
                    activeSegment && activeSegment !== s.id ? 'opacity-40' : 'opacity-100'
                  }`}
                  title={`${s.label}: ${displayMoney(s.cents)} (${s.pct}%)`}
                />
              );
            })}
          </div>

          {/* Legenda dos Segmentos */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1.5 text-xs">
            {segments.map((s) => (
              <div
                key={s.id}
                onMouseEnter={() => setActiveSegment(s.id)}
                onMouseLeave={() => setActiveSegment(null)}
                className={`p-2 sm:p-3 rounded-xl border transition-all ${
                  activeSegment === s.id
                    ? 'bg-white/10 border-white/20'
                    : 'bg-white/8 border-white/8'
                }`}
              >
                <div className="flex items-center gap-1.5 text-[11px] text-emerald-50/90">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: s.color }}
                  />
                  <span className="truncate">{s.label}</span>
                </div>
                <div className="mt-0.5 flex items-baseline justify-between gap-1">
                  <span className="font-bold text-white text-xs num-tabular">
                    {displayMoney(s.cents)}
                  </span>
                  <span className="text-[10px] text-emerald-100/85 font-semibold num-tabular">
                    {s.pct}%
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        )}

        {/* Rodapé com Navegação Rápida para Contas e Caixinhas */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/15 text-xs">
          <div className="flex items-center gap-4 text-emerald-50/90 text-[11px]">
            <span>
              Saldo bancário atual: <strong className="text-white num-tabular">{displayMoney(summary.accountsBalanceTotalCents)}</strong>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onNavigateToMore}
              className="flex items-center gap-1.5 text-emerald-50/90 hover:text-white transition-colors text-[11px] font-medium underline underline-offset-4 decoration-white/50 hover:decoration-white"
            >
              <Landmark className="w-3.5 h-3.5 text-emerald-100/85" />
              <span>Contas</span>
            </button>
            <span className="text-emerald-100/70">·</span>
            <button
              onClick={() => onNavigateToPlan('caixinhas')}
              className="flex items-center gap-1.5 text-emerald-50/90 hover:text-white transition-colors text-[11px] font-medium underline underline-offset-4 decoration-white/50 hover:decoration-white"
            >
              <PiggyBank className="w-3.5 h-3.5 text-amber-400" />
              <span>Caixinhas ({displayMoney(summary.caixinhasTotalCents)})</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
