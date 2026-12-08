/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Target,
  Copy,
  AlertTriangle,
  CheckCircle,
  Plus,
  TrendingDown,
  Edit2,
  Check,
  X,
} from 'lucide-react';
import { BudgetComparison, Category } from '../types/finance';
import { formatCentsToBRL } from '../utils/currency';
import { CurrencyInput } from './CurrencyInput';
import { getPreviousMonth } from '../utils/date';

interface BudgetViewProps {
  currentMonth: string;
  categories: Category[];
  budgetComparison: BudgetComparison[];
  onSetBudget: (categoryId: string, plannedAmountCents: number) => Promise<void>;
  onCopyFromPrevious: (currentMonth: string, previousMonth: string) => Promise<void>;
}

export const BudgetView: React.FC<BudgetViewProps> = ({
  currentMonth,
  categories,
  budgetComparison,
  onSetBudget,
  onCopyFromPrevious,
}) => {
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCents, setEditingCents] = useState<number>(0);
  const [isCopying, setIsCopying] = useState<boolean>(false);

  const expenseCategories = categories.filter((c) => c.type === 'expense');

  // Totais orçados, realizados e pendentes
  const totalPlannedCents = budgetComparison.reduce((s, b) => s + b.plannedAmountCents, 0);
  const totalRealizedCents = budgetComparison.reduce((s, b) => s + b.realizedAmountCents, 0);
  const totalPendingCents = budgetComparison.reduce((s, b) => s + b.pendingAmountCents, 0);
  const totalCommittedCents = totalRealizedCents + totalPendingCents;
  const overallPct = totalPlannedCents > 0 ? Math.round((totalRealizedCents / totalPlannedCents) * 100) : 0;

  const handleStartEdit = (catId: string, currentPlanned: number) => {
    setEditingCatId(catId);
    setEditingCents(currentPlanned);
  };

  const handleSaveBudget = async (catId: string) => {
    await onSetBudget(catId, editingCents);
    setEditingCatId(null);
  };

  const handleCopyPrevious = async () => {
    setIsCopying(true);
    const prev = getPreviousMonth(currentMonth);
    await onCopyFromPrevious(currentMonth, prev);
    setIsCopying(false);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner & Ações */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold text-app-text dark:text-white tracking-tight flex items-center gap-2">
            <Target className="w-5 h-5 text-app-accent" />
            <span>Orçamento por Categoria</span>
          </h2>
          <p className="text-xs sm:text-sm text-app-muted mt-0.5">
            Defina tetos de gastos e compare o realizado (pago) e o comprometido (pendente)
          </p>
        </div>

        <button
          onClick={handleCopyPrevious}
          disabled={isCopying}
          className="self-start sm:self-auto h-10 px-3.5 flex items-center gap-2 bg-app-surface hover:bg-slate-50 text-app-text dark:text-slate-200 text-xs font-bold rounded-xl border border-app-border shadow-sm transition-all disabled:opacity-50"
          title="Copia os limites do mês anterior sem duplicar pagamentos"
        >
          <Copy className="w-3.5 h-3.5 text-app-accent" />
          <span>{isCopying ? 'Copiando...' : 'Copiar do Mês Anterior'}</span>
        </button>
      </div>

      {/* Cartões de Resumo do Orçamento */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="motion-card bg-app-surface border border-app-border rounded-2xl p-4 sm:p-5 shadow-sm">
          <div className="text-xs font-medium text-app-muted mb-1">
            Teto Total Planejado
          </div>
          <div className="text-xl sm:text-2xl font-extrabold num-tabular text-app-accent">
            {formatCentsToBRL(totalPlannedCents)}
          </div>
          <div className="text-[11px] text-app-muted mt-1">
            Soma dos limites das categorias
          </div>
        </div>

        <div className="motion-card bg-app-surface border border-app-border rounded-2xl p-4 sm:p-5 shadow-sm">
          <div className="text-xs font-medium text-app-muted mb-1">
            Total Já Pago
          </div>
          <div className="text-xl sm:text-2xl font-extrabold num-tabular text-app-text dark:text-white">
            {formatCentsToBRL(totalRealizedCents)}
          </div>
          <div className="text-[11px] text-app-muted mt-1">
            {overallPct}% do limite utilizado
          </div>
        </div>

        <div className="motion-card bg-app-surface border border-app-border rounded-2xl p-4 sm:p-5 shadow-sm">
          <div className="text-xs font-medium text-app-muted mb-1">
            Comprometido Total
          </div>
          <div className="text-xl sm:text-2xl font-extrabold num-tabular text-app-warning">
            {formatCentsToBRL(totalCommittedCents)}
          </div>
          <div className="text-[11px] text-app-muted mt-1">
            Pago + {formatCentsToBRL(totalPendingCents)} pendentes
          </div>
        </div>
      </div>

      {/* Legenda de Barras */}
      <div className="flex flex-wrap items-center gap-4 px-2 text-xs text-app-muted">
        <div className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-brand-petrol" />
          <span>Valor Efetivamente Pago</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-[#F59E0B]" />
          <span>Comprometido (Contas a Pagar)</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-slate-200 dark:bg-slate-700" />
          <span>Disponível no Limite</span>
        </div>
      </div>

      {/* Lista de Categorias e Orçamentos */}
      <div className="motion-card bg-app-surface border border-app-border rounded-2xl overflow-hidden shadow-sm divide-y divide-app-border">
        {expenseCategories.map((cat) => {
          const comp = budgetComparison.find((b) => b.categoryId === cat.id);
          const planned = comp?.plannedAmountCents || 0;
          const realized = comp?.realizedAmountCents || 0;
          const pending = comp?.pendingAmountCents || 0;
          const isEditing = editingCatId === cat.id;

          const pctRealized = planned > 0 ? Math.round((realized / planned) * 100) : 0;
          const pctPending = planned > 0 ? Math.round((pending / planned) * 100) : 0;
          const pctTotal = pctRealized + pctPending;

          const isOver = pctRealized > 100;
          const isNear = pctRealized >= 80 && !isOver;

          return (
            <div key={cat.id} className="p-4 sm:p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div
                    className="w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs shrink-0"
                    style={{ backgroundColor: `${cat.color}20`, color: cat.color }}
                  >
                    {cat.name.charAt(0)}
                  </div>
                  <div>
                    <h3 className="font-bold text-sm text-app-text dark:text-white">
                      {cat.name}
                    </h3>
                    <div className="text-[11px] text-app-muted mt-0.5">
                      Pago: <strong className="text-app-text dark:text-slate-200 num-tabular">{formatCentsToBRL(realized)}</strong>
                      {pending > 0 && (
                        <span> · A pagar: <strong className="text-app-warning num-tabular">{formatCentsToBRL(pending)}</strong></span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Edição do Limite */}
                <div className="flex items-center gap-2 self-start sm:self-auto">
                  {isEditing ? (
                    <div className="flex items-center gap-1.5">
                      <div className="w-32">
                        <CurrencyInput
                          valueCents={editingCents}
                          onChangeCents={setEditingCents}
                          className="w-full h-9 px-2.5 rounded-lg border border-app-accent bg-app-canvas text-xs font-bold text-app-text dark:text-white"
                          autoFocus={true}
                        />
                      </div>
                      <button
                        onClick={() => handleSaveBudget(cat.id)}
                        className="p-2 rounded-lg bg-[#10B981] hover:bg-[#059669] text-white"
                        title="Salvar teto"
                      >
                        <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      </button>
                      <button
                        onClick={() => setEditingCatId(null)}
                        className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-app-muted"
                        title="Cancelar"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <div className="text-right">
                        <div className="text-xs font-bold num-tabular text-app-text dark:text-white">
                          {planned > 0 ? formatCentsToBRL(planned) : 'Sem limite definido'}
                        </div>
                        <div
                          className={`text-[10px] font-bold ${
                            isOver ? 'text-app-negative' : isNear ? 'text-app-warning' : 'text-app-accent'
                          }`}
                        >
                          {planned > 0 ? `${pctRealized}% pago` : 'Toque para definir'}
                        </div>
                      </div>

                      <button
                        onClick={() => handleStartEdit(cat.id, planned)}
                        className="p-1.5 rounded-lg text-app-muted hover:text-app-accent hover:bg-app-accent/10 transition-colors"
                        title="Editar teto de gastos"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Barra de Progresso com Pago e Comprometido */}
              {planned > 0 && (
                <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                  {/* Fatia Paga */}
                  <div
                    className={`h-full transition-all duration-300 ${
                      isOver ? 'bg-[#EF4444]' : isNear ? 'bg-[#F59E0B]' : 'bg-brand-petrol'
                    }`}
                    style={{ width: `${Math.min(pctRealized, 100)}%` }}
                    title={`Pago: ${pctRealized}%`}
                  />
                  {/* Fatia Comprometida (Pendente) */}
                  {pctPending > 0 && pctRealized < 100 && (
                    <div
                      className="h-full bg-[#F59E0B]/70 transition-all duration-300"
                      style={{ width: `${Math.min(pctPending, 100 - pctRealized)}%` }}
                      title={`A pagar: ${pctPending}%`}
                    />
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
