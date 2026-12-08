/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo } from 'react';
import { Hammer, Sparkles, TrendingUp, ChevronRight, PiggyBank, Target } from 'lucide-react';
import { Caixinha } from '../types/finance';
import { formatCentsToBRL } from '../utils/currency';

interface ProjectTrackerCardProps {
  caixinhas: Caixinha[];
  onNavigateToPlan: (subTab?: 'budget' | 'caixinhas') => void;
  hideBalances?: boolean;
}

export const ProjectTrackerCard: React.FC<ProjectTrackerCardProps> = ({
  caixinhas = [],
  onNavigateToPlan,
  hideBalances = false,
}) => {
  const displayMoney = (cents: number) => {
    if (hideBalances) return '••••••';
    return formatCentsToBRL(cents);
  };

  // Encontra caixinha vinculada a projeto ou obra
  const projectCaixinha = useMemo(() => {
    // 1. Procura por palavras-chave de projeto / obra
    const found = caixinhas.find((c) => {
      const name = c.name.toLowerCase();
      return (
        name.includes('obra') ||
        name.includes('reforma') ||
        name.includes('apartamento') ||
        name.includes('projeto') ||
        name.includes('constru')
      );
    });

    if (found) return found;

    // 2. Se não encontrar, pega a caixinha com meta definida ou a primeira
    return caixinhas.find((c) => c.targetAmountCents && c.targetAmountCents > 0) || caixinhas[0];
  }, [caixinhas]);

  // Valores padrão ou da caixinha vinculada
  const projectName = projectCaixinha ? projectCaixinha.name : 'Obra - Apartamento';
  const currentBalance = projectCaixinha ? projectCaixinha.currentBalanceCents : 3500000; // R$ 35.000 padrão
  const targetAmount = projectCaixinha?.targetAmountCents || 8000000; // R$ 80.000 padrão

  const progressPct = Math.min(100, Math.round((currentBalance / targetAmount) * 100));

  return (
    <div className="motion-card bg-app-surface border border-app-border rounded-3xl p-5 sm:p-6 shadow-sm space-y-4">
      {/* Topo do Card */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-indigo-500/10 text-indigo-500 flex items-center justify-center">
            <Hammer className="w-4 h-4 stroke-[2.5]" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-500">
                Projeto Especial
              </span>
              <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />
            </div>
            <h2 className="text-sm font-bold text-app-text dark:text-white truncate max-w-[200px]">
              {projectName}
            </h2>
          </div>
        </div>

        <button
          onClick={() => onNavigateToPlan('caixinhas')}
          className="text-xs font-semibold text-app-accent hover:underline flex items-center gap-0.5"
        >
          <span>Aportar</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Caixa de Métricas do Projeto */}
      <div className="p-4 rounded-2xl bg-app-canvas border border-app-border space-y-3">
        <div className="flex items-baseline justify-between">
          <div>
            <div className="text-[10px] text-app-muted uppercase font-semibold">
              Valor Investido / Acumulado
            </div>
            <div className="text-xl font-extrabold text-app-text dark:text-white num-tabular mt-0.5">
              {displayMoney(currentBalance)}
            </div>
          </div>

          <div className="text-right">
            <div className="text-[10px] text-app-muted uppercase font-semibold">
              Orçamento Previsto
            </div>
            <div className="text-xs font-bold text-app-muted dark:text-slate-300 num-tabular mt-0.5">
              {displayMoney(targetAmount)}
            </div>
          </div>
        </div>

        {/* Barra de Progresso com Gradiente Índigo/Azul */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Taxa de Conclusão da Obra
            </span>
            <span className="font-extrabold text-indigo-500 num-tabular">
              {progressPct}%
            </span>
          </div>

          <div className="w-full h-3 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              style={{ width: `${progressPct}%` }}
              className="h-full rounded-full bg-brand-petrol transition-all duration-500"
            />
          </div>
        </div>

        {/* Detalhes de Status */}
        <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-200/60 dark:border-slate-800/60">
          <span className="flex items-center gap-1 font-medium">
            <Target className="w-3.5 h-3.5 text-indigo-400" />
            Meta ativa vinculada a Caixinhas
          </span>
          <span className="font-semibold text-app-positive dark:text-emerald-400">
            Rendimento CDI ativo
          </span>
        </div>
      </div>
    </div>
  );
};
