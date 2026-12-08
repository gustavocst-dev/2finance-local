/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { ChevronLeft, ChevronRight, Calendar } from 'lucide-react';
import {
  canNavigateNext,
  canNavigatePrevious,
  formatMonthName,
  getCurrentMonth,
  getMaxAllowedMonth,
  getNextMonth,
  getPreviousMonth,
} from '../utils/date';

interface MonthSelectorProps {
  currentMonth: string; // YYYY-MM
  onMonthChange: (month: string) => void;
  startMonth?: string; // Mês inicial do usuário
  className?: string;
}

export const MonthSelector: React.FC<MonthSelectorProps> = ({
  currentMonth,
  onMonthChange,
  startMonth,
  className = '',
}) => {
  const currentActual = getCurrentMonth();
  const isCurrent = currentMonth === currentActual;
  const maxMonth = getMaxAllowedMonth(12);

  const canPrev = canNavigatePrevious(currentMonth, startMonth);
  const canNext = canNavigateNext(currentMonth, maxMonth);

  return (
    <div className={`flex items-center gap-1.5 sm:gap-2 ${className}`}>
      {/* Botão Mês Anterior */}
      <button
        onClick={() => {
          if (canPrev) onMonthChange(getPreviousMonth(currentMonth));
        }}
        disabled={!canPrev}
        className={`p-2 rounded-xl border transition-colors ${
          canPrev
            ? 'bg-white hover:bg-slate-50 text-app-text border-[#E4E9F2] dark:bg-dark-surface dark:hover:bg-[#1A2538] dark:text-slate-200 dark:border-[#1E293B]'
            : 'opacity-40 cursor-not-allowed bg-slate-50 text-slate-400 border-slate-200 dark:bg-slate-900 dark:border-slate-800'
        }`}
        title={canPrev ? 'Mês anterior' : 'Início do histórico'}
        aria-label="Mês anterior"
      >
        <ChevronLeft className="w-4 h-4" />
      </button>

      {/* Rótulo do Mês e Seletor */}
      <div className="relative flex items-center gap-2 px-3.5 py-2 rounded-xl bg-app-surface border border-app-border shadow-sm hover:border-app-accent/50 transition-colors cursor-pointer group">
        <Calendar className="w-4 h-4 text-app-accent shrink-0" />
        <span className="text-xs sm:text-sm font-bold text-app-text dark:text-slate-100 whitespace-nowrap">
          {formatMonthName(currentMonth)}
        </span>
        <input
          type="month"
          min={startMonth}
          max={maxMonth}
          value={currentMonth}
          onChange={(e) => {
            if (e.target.value) {
              if (e.target.value > maxMonth) {
                onMonthChange(maxMonth);
              } else if (startMonth && e.target.value < startMonth) {
                onMonthChange(startMonth);
              } else {
                onMonthChange(e.target.value);
              }
            }
          }}
          className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
          title="Clique para escolher mês e ano"
        />
      </div>

      {/* Botão Próximo Mês */}
      <button
        onClick={() => {
          if (canNext) onMonthChange(getNextMonth(currentMonth));
        }}
        disabled={!canNext}
        className={`p-2 rounded-xl border transition-colors ${
          canNext
            ? 'bg-white hover:bg-slate-50 text-app-text border-[#E4E9F2] dark:bg-dark-surface dark:hover:bg-[#1A2538] dark:text-slate-200 dark:border-[#1E293B]'
            : 'opacity-40 cursor-not-allowed bg-slate-50 text-slate-400 border-slate-200 dark:bg-slate-900 dark:border-slate-800'
        }`}
        title={canNext ? 'Próximo mês' : 'Limite de 12 meses futuros atingido'}
        aria-label="Próximo mês"
      >
        <ChevronRight className="w-4 h-4" />
      </button>

      {/* Botão Mês Atual */}
      {!isCurrent && (
        <button
          onClick={() => onMonthChange(currentActual)}
          className="px-3 py-1.5 text-xs font-semibold text-app-accent hover:bg-app-accent/10 rounded-xl border border-app-accent/30 transition-all whitespace-nowrap"
        >
          Mês atual
        </button>
      )}
    </div>
  );
};
