/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { Check, X, CheckSquare, Square, AlertCircle } from 'lucide-react';
import { Category, FinancialAccount } from '../types/finance';
import { formatCentsToBRL } from '../utils/currency';
import { formatDateToBR } from '../utils/date';

export interface StatementPreviewItem {
  id: string;
  date: string;
  originalDescription: string;
  cleanMerchant: string;
  amount: number;
  amountCents: number;
  type: 'income' | 'expense';
  category: string;
  categoryId: string;
  isDuplicate: boolean;
  selected: boolean;
}

interface StatementPreviewCardProps {
  items: StatementPreviewItem[];
  accounts: FinancialAccount[];
  categories: Category[];
  isConfirmed?: boolean;
  isCancelled?: boolean;
  isLoading?: boolean;
  confirmedSummary?: string;
  onConfirmBatch: (
    selectedItems: StatementPreviewItem[],
    accountId: string,
    defaultStatus: 'realized' | 'pending'
  ) => Promise<void>;
  onCancelBatch: () => void;
}

export const StatementPreviewCard: React.FC<StatementPreviewCardProps> = ({
  items: initialItems,
  accounts,
  categories,
  isConfirmed = false,
  isCancelled = false,
  isLoading = false,
  confirmedSummary,
  onConfirmBatch,
  onCancelBatch,
}) => {
  const [rows, setRows] = useState<StatementPreviewItem[]>(initialItems);
  const defaultAccount = accounts.find((a) => a.isDefault) || accounts[0];
  const [accountId, setAccountId] = useState<string>(defaultAccount?.id || '');
  const [defaultStatus, setDefaultStatus] = useState<'realized' | 'pending'>('realized');

  const toggleRow = (id: string) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, selected: !r.selected } : r)));
  };

  const updateRowCategory = (id: string, newCatId: string) => {
    const found = categories.find((c) => c.id === newCatId);
    setRows((prev) =>
      prev.map((r) =>
        r.id === id
          ? { ...r, categoryId: newCatId, category: found?.name || r.category }
          : r
      )
    );
  };

  const allSelected = rows.length > 0 && rows.every((r) => r.selected);

  const toggleAll = () => {
    const next = !allSelected;
    setRows((prev) => prev.map((r) => ({ ...r, selected: next })));
  };

  const { selectedRows, selectedIncomeCents, selectedExpenseCents, duplicateCount } = useMemo(() => {
    const sel = rows.filter((r) => r.selected);
    let inc = 0;
    let exp = 0;
    for (const r of sel) {
      if (r.type === 'income') inc += r.amountCents;
      else exp += r.amountCents;
    }
    const dups = rows.filter((r) => r.isDuplicate).length;
    return {
      selectedRows: sel,
      selectedIncomeCents: inc,
      selectedExpenseCents: exp,
      duplicateCount: dups,
    };
  }, [rows]);

  if (isConfirmed) {
    return (
      <div className="motion-card mt-2 w-full rounded-xl border border-app-border bg-app-surface px-3.5 py-2.5 text-xs text-app-positive font-semibold flex items-center gap-2">
        <Check className="w-4 h-4 shrink-0" />
        <span>{confirmedSummary || 'Transações confirmadas e lançadas no painel.'}</span>
      </div>
    );
  }

  if (isCancelled) {
    return (
      <div className="motion-card mt-2 w-full rounded-xl border border-app-border bg-app-surface px-3.5 py-2.5 text-xs text-app-muted">
        Importação cancelada — nenhuma transação foi gravada.
      </div>
    );
  }

  const netCents = selectedIncomeCents - selectedExpenseCents;

  return (
    <div className="motion-card mt-2.5 w-full rounded-2xl border border-app-border bg-app-surface overflow-hidden">
      {/* Cabeçalho com Seleção de Conta e Situação */}
      <div className="p-3 bg-app-canvas border-b border-app-border space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] font-bold text-app-text dark:text-white uppercase tracking-wider">
            Prévia de Importação ({rows.length} itens)
          </div>
          {duplicateCount > 0 && (
            <div className="text-[11px] text-[#D97706] dark:text-amber-400 font-medium flex items-center gap-1">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{duplicateCount} possível(is) duplicata(s) desmarcada(s)</span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <label className="block space-y-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-app-muted">
              Conta de Destino
            </span>
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              disabled={isLoading}
              className="w-full h-8 px-2.5 rounded-lg bg-app-surface border border-app-border text-xs font-medium text-app-text dark:text-white focus:outline-none focus:border-app-accent"
            >
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-app-muted">
              Status dos Lançamentos
            </span>
            <select
              value={defaultStatus}
              onChange={(e) => setDefaultStatus(e.target.value as 'realized' | 'pending')}
              disabled={isLoading}
              className="w-full h-8 px-2.5 rounded-lg bg-app-surface border border-app-border text-xs font-medium text-app-text dark:text-white focus:outline-none focus:border-app-accent"
            >
              <option value="realized">Pago / Recebido (Extrato)</option>
              <option value="pending">Pendente (Fatura a vencer)</option>
            </select>
          </label>
        </div>
      </div>

      {/* Tabela de Transações Extraídas */}
      <div className="overflow-x-auto max-h-72 overflow-y-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="sticky top-0 z-10 bg-app-canvas border-b border-app-border text-[10px] uppercase tracking-wider text-app-muted">
            <tr>
              <th className="py-2 pl-3 pr-1.5 w-8">
                <button
                  type="button"
                  onClick={toggleAll}
                  title={allSelected ? 'Desmarcar todos' : 'Selecionar todos'}
                  className="text-app-accent flex items-center justify-center"
                >
                  {allSelected ? (
                    <CheckSquare className="w-4 h-4" />
                  ) : (
                    <Square className="w-4 h-4 text-app-muted" />
                  )}
                </button>
              </th>
              <th className="py-2 px-2 font-semibold whitespace-nowrap">Data</th>
              <th className="py-2 px-2 font-semibold">Estabelecimento</th>
              <th className="py-2 px-2 font-semibold">Categoria</th>
              <th className="py-2 pl-2 pr-3 font-semibold text-right whitespace-nowrap">Valor</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-app-border">
            {rows.map((row) => {
              const catsForType = categories.filter((c) => c.type === row.type);
              const showOriginal =
                row.originalDescription &&
                row.originalDescription.toLowerCase() !== row.cleanMerchant.toLowerCase();

              return (
                <tr
                  key={row.id}
                  className={`transition-colors ${
                    row.selected
                      ? 'bg-app-surface hover:bg-app-canvas/70 dark:hover:bg-[#1A2538]/40'
                      : 'bg-app-canvas/50 dark:bg-dark-canvas/50 opacity-60'
                  }`}
                >
                  <td className="py-2 pl-3 pr-1.5 align-top">
                    <button
                      type="button"
                      onClick={() => toggleRow(row.id)}
                      className="mt-0.5 text-app-accent flex items-center justify-center"
                      aria-label={`Selecionar ${row.cleanMerchant}`}
                    >
                      {row.selected ? (
                        <CheckSquare className="w-4 h-4" />
                      ) : (
                        <Square className="w-4 h-4 text-app-muted" />
                      )}
                    </button>
                  </td>

                  <td className="py-2 px-2 align-top whitespace-nowrap font-mono tabular-nums text-[11px] text-app-muted">
                    {formatDateToBR(row.date)}
                  </td>

                  <td className="py-2 px-2 align-top min-w-[130px] max-w-[180px]">
                    <div className="font-semibold text-app-text dark:text-white truncate">
                      {row.cleanMerchant}
                    </div>
                    {showOriginal && (
                      <div
                        className="text-[10px] text-app-muted truncate"
                        title={row.originalDescription}
                      >
                        {row.originalDescription}
                      </div>
                    )}
                    {row.isDuplicate && (
                      <div className="text-[10px] font-semibold text-[#D97706] dark:text-amber-400 mt-0.5">
                        Possível duplicata
                      </div>
                    )}
                  </td>

                  <td className="py-2 px-2 align-top min-w-[110px]">
                    <select
                      value={row.categoryId}
                      onChange={(e) => updateRowCategory(row.id, e.target.value)}
                      disabled={isLoading}
                      className="w-full h-7 px-1.5 rounded-lg bg-app-canvas border border-app-border text-[11px] text-app-text dark:text-slate-200 focus:outline-none focus:border-app-accent"
                    >
                      {catsForType.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                  </td>

                  <td
                    className={`py-2 pl-2 pr-3 align-top text-right whitespace-nowrap font-mono tabular-nums font-bold text-[11px] ${
                      row.type === 'income'
                        ? 'text-app-positive'
                        : 'text-app-text dark:text-slate-100'
                    }`}
                  >
                    {row.type === 'income' ? '+' : '-'}
                    {formatCentsToBRL(row.amountCents)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Rodapé Matemático e Ações */}
      <div className="p-3 bg-app-canvas border-t border-app-border space-y-3">
        <div className="grid grid-cols-3 gap-2 text-[11px] border-b border-app-border pb-2.5">
          <div>
            <div className="text-app-muted text-[10px]">Entradas</div>
            <div className="font-bold font-mono tabular-nums text-app-positive">
              +{formatCentsToBRL(selectedIncomeCents)}
            </div>
          </div>
          <div>
            <div className="text-app-muted text-[10px]">Saídas</div>
            <div className="font-bold font-mono tabular-nums text-app-negative">
              -{formatCentsToBRL(selectedExpenseCents)}
            </div>
          </div>
          <div className="text-right">
            <div className="text-app-muted text-[10px]">Líquido</div>
            <div
              className={`font-bold font-mono tabular-nums ${
                netCents >= 0 ? 'text-app-positive' : 'text-app-text dark:text-white'
              }`}
            >
              {netCents >= 0 ? '+' : '-'}
              {formatCentsToBRL(Math.abs(netCents))}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onConfirmBatch(selectedRows, accountId, defaultStatus)}
            disabled={selectedRows.length === 0 || !accountId || isLoading}
            className="flex-1 h-9 px-3 rounded-xl bg-brand-petrol hover:bg-brand-petrol-hover text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <Check className="w-3.5 h-3.5" />
            <span>
              Confirmar e Lançar ({selectedRows.length}{' '}
              {selectedRows.length === 1 ? 'transação' : 'transações'})
            </span>
          </button>

          <button
            type="button"
            onClick={onCancelBatch}
            disabled={isLoading}
            className="h-9 px-3 rounded-xl border border-app-border bg-app-surface hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-app-muted dark:text-slate-300 flex items-center gap-1 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
            <span>Cancelar</span>
          </button>
        </div>
      </div>
    </div>
  );
};
