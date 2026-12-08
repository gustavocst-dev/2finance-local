import { OverlayMotion } from './OverlayMotion';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import {
  Plus,
  Search,
  Filter,
  CheckCircle,
  Clock,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowRightLeft,
  Edit2,
  Trash2,
  Check,
  Calendar,
  X,
  CreditCard,
  Building,
  User,
  Users,
} from 'lucide-react';
import { Category, FinancialAccount, Transaction } from '../types/finance';
import { formatCentsToBRL } from '../utils/currency';
import { formatDateToBR, formatFriendlyDate, isOverdue } from '../utils/date';
import { useAuth } from '../context/AuthContext';

interface TransactionsViewProps {
  transactions: Transaction[];
  categories: Category[];
  accounts: FinancialAccount[];
  initialSubTab?: 'all' | 'pending' | 'overdue' | 'paid';
  initialCategoryId?: string;
  onOpenNewTransaction: () => void;
  onEditTransaction: (tx: Transaction) => void;
  onDeleteTransaction: (id: string, isRecurring?: boolean) => void;
  onTogglePaid: (id: string) => void;
}

export const TransactionsView: React.FC<TransactionsViewProps> = ({
  transactions,
  categories,
  accounts,
  initialSubTab = 'all',
  initialCategoryId,
  onOpenNewTransaction,
  onEditTransaction,
  onDeleteTransaction,
  onTogglePaid,
}) => {
  const { user } = useAuth();
  const [subTab, setSubTab] = useState<'all' | 'pending' | 'overdue' | 'paid'>(initialSubTab);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>(initialCategoryId || 'all');
  const [selectedAccount, setSelectedAccount] = useState<string>('all');
  const [selectedType, setSelectedType] = useState<'all' | 'income' | 'expense' | 'transfer'>('all');
  const [detailTx, setDetailTx] = useState<Transaction | null>(null);

  // Filtragem
  const filtered = useMemo(() => {
    return transactions.filter((t) => {
      // Situação (sub-abas)
      if (subTab === 'pending') {
        if (t.status !== 'pending') return false;
      } else if (subTab === 'overdue') {
        if (!isOverdue(t.dueDate, t.status)) return false;
      } else if (subTab === 'paid') {
        if (t.status !== 'paid' && t.status !== 'received') return false;
      }

      // Tipo
      if (selectedType !== 'all' && t.type !== selectedType) return false;

      // Categoria
      if (selectedCategory !== 'all' && t.categoryId !== selectedCategory) return false;

      // Conta
      if (selectedAccount !== 'all' && t.accountId !== selectedAccount) return false;

      // Busca
      if (search.trim()) {
        const term = search.toLowerCase();
        const matchDesc = t.description.toLowerCase().includes(term);
        const matchCat = (t.categoryName || '').toLowerCase().includes(term);
        const matchAcc = (t.accountName || '').toLowerCase().includes(term);
        if (!matchDesc && !matchCat && !matchAcc) return false;
      }

      return true;
    });
  }, [transactions, subTab, selectedType, selectedCategory, selectedAccount, search]);

  // Agrupamento por data (ordem decrescente de data)
  const groupedByDate = useMemo(() => {
    const groups: { [date: string]: Transaction[] } = {};
    const sorted = [...filtered].sort((a, b) => b.dueDate.localeCompare(a.dueDate));

    for (const tx of sorted) {
      if (!groups[tx.dueDate]) groups[tx.dueDate] = [];
      groups[tx.dueDate].push(tx);
    }
    return groups;
  }, [filtered]);

  // Contadores
  const pendingCount = transactions.filter((t) => t.status === 'pending').length;
  const overdueCount = transactions.filter((t) => isOverdue(t.dueDate, t.status)).length;
  const paidCount = transactions.filter((t) => t.status === 'paid' || t.status === 'received').length;

  const hasActiveFilters =
    selectedCategory !== 'all' || selectedAccount !== 'all' || selectedType !== 'all' || search.trim() !== '';

  return (
    <div className="space-y-5 pb-24 lg:pb-12 max-w-6xl mx-auto">
      {/* Top Banner & Ações */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-app-text dark:text-white tracking-tight">
            Lançamentos & Contas
          </h1>
          <p className="text-xs sm:text-sm text-app-muted mt-0.5">
            Organização mês a mês com controle de pagamentos e filtros inteligentes
          </p>
        </div>

        <button
          onClick={onOpenNewTransaction}
          className="self-start sm:self-auto h-11 px-4 flex items-center gap-2 bg-brand-petrol hover:bg-brand-petrol-hover active:scale-95 text-white text-xs font-bold rounded-xl shadow-md shadow-brand-petrol/25 transition-all"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          <span>Novo Lançamento</span>
        </button>
      </div>

      {/* Sub-Abas de Situação (Todas, Pendentes, Atrasadas, Pagas) */}
      <div className="flex items-center gap-1.5 p-1 bg-app-surface rounded-2xl border border-app-border overflow-x-auto no-scrollbar shadow-sm">
        <button
          onClick={() => setSubTab('all')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
            subTab === 'all'
              ? 'bg-brand-petrol text-white shadow-sm'
              : 'text-app-muted hover:text-app-text'
          }`}
        >
          <span>Todas</span>
          <span className="text-[10px] num-tabular opacity-80">({transactions.length})</span>
        </button>

        <button
          onClick={() => setSubTab('pending')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
            subTab === 'pending'
              ? 'bg-[#F59E0B] text-white shadow-sm'
              : 'text-app-muted hover:text-app-text'
          }`}
        >
          <span>Pendentes</span>
          {pendingCount > 0 && (
            <span className="text-[10px] num-tabular font-extrabold px-1.5 py-0.2 bg-black/20 rounded-full">
              {pendingCount}
            </span>
          )}
        </button>

        <button
          onClick={() => setSubTab('overdue')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
            subTab === 'overdue'
              ? 'bg-[#EF4444] text-white shadow-sm'
              : 'text-app-muted hover:text-app-text'
          }`}
        >
          <span>Atrasadas</span>
          {overdueCount > 0 && (
            <span className="text-[10px] num-tabular font-extrabold px-1.5 py-0.2 bg-black/20 rounded-full">
              {overdueCount}
            </span>
          )}
        </button>

        <button
          onClick={() => setSubTab('paid')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
            subTab === 'paid'
              ? 'bg-[#10B981] text-white shadow-sm'
              : 'text-app-muted hover:text-app-text'
          }`}
        >
          <span>Pagas</span>
          <span className="text-[10px] num-tabular opacity-80">({paidCount})</span>
        </button>
      </div>

      {/* Barra de Busca e Filtros */}
      <div className="motion-card bg-app-surface border border-app-border rounded-2xl p-3.5 space-y-3 shadow-sm">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
          {/* Busca Compacta */}
          <div className="relative sm:col-span-1">
            <Search className="w-4 h-4 text-app-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Buscar lançamento..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-app-canvas border border-app-border text-xs font-medium text-app-text dark:text-white placeholder:text-app-muted focus:outline-none focus:border-app-accent"
            />
          </div>

          {/* Filtro de Tipo */}
          <select
            value={selectedType}
            onChange={(e) => setSelectedType(e.target.value as any)}
            className="h-10 px-3 rounded-xl bg-app-canvas border border-app-border text-xs font-semibold text-app-text dark:text-white focus:outline-none focus:border-app-accent"
          >
            <option value="all">Todos os Tipos</option>
            <option value="expense">Despesas</option>
            <option value="income">Receitas</option>
            <option value="transfer">Transferências</option>
          </select>

          {/* Filtro de Categoria */}
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="h-10 px-3 rounded-xl bg-app-canvas border border-app-border text-xs font-semibold text-app-text dark:text-white focus:outline-none focus:border-app-accent"
          >
            <option value="all">Todas as Categorias</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.type === 'income' ? 'Receita' : 'Despesa'})
              </option>
            ))}
          </select>

          {/* Filtro de Conta Financeira */}
          <select
            value={selectedAccount}
            onChange={(e) => setSelectedAccount(e.target.value)}
            className="h-10 px-3 rounded-xl bg-app-canvas border border-app-border text-xs font-semibold text-app-text dark:text-white focus:outline-none focus:border-app-accent"
          >
            <option value="all">Todas as Contas</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.institution})
              </option>
            ))}
          </select>
        </div>

        {/* Chips de Filtros Ativos Removíveis */}
        {hasActiveFilters && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-app-border">
            <span className="text-[11px] font-semibold text-app-muted mr-1">
              Filtros ativos:
            </span>

            {search && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-app-accent/10 text-app-accent text-[11px] font-bold">
                Busca: "{search}"
                <button onClick={() => setSearch('')} className="hover:opacity-75">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}

            {selectedType !== 'all' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-app-accent/10 text-app-accent text-[11px] font-bold">
                Tipo: {selectedType === 'income' ? 'Receitas' : selectedType === 'expense' ? 'Despesas' : 'Transferências'}
                <button onClick={() => setSelectedType('all')} className="hover:opacity-75">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}

            {selectedCategory !== 'all' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-app-accent/10 text-app-accent text-[11px] font-bold">
                Categoria: {categories.find((c) => c.id === selectedCategory)?.name || 'Selecionada'}
                <button onClick={() => setSelectedCategory('all')} className="hover:opacity-75">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}

            {selectedAccount !== 'all' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-app-accent/10 text-app-accent text-[11px] font-bold">
                Conta: {accounts.find((a) => a.id === selectedAccount)?.name || 'Selecionada'}
                <button onClick={() => setSelectedAccount('all')} className="hover:opacity-75">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}

            <button
              onClick={() => {
                setSearch('');
                setSelectedType('all');
                setSelectedCategory('all');
                setSelectedAccount('all');
              }}
              className="text-[11px] font-bold text-app-negative hover:underline ml-auto"
            >
              Limpar todos
            </button>
          </div>
        )}
      </div>

      {/* Lista Agrupada por Data */}
      {Object.keys(groupedByDate).length === 0 ? (
        <div className="motion-card bg-app-surface border border-app-border rounded-2xl p-12 text-center text-app-muted text-xs space-y-3">
          <p>Nenhum lançamento encontrado para os filtros selecionados.</p>
          <button
            onClick={onOpenNewTransaction}
            className="px-4 py-2 text-xs font-bold text-white bg-brand-petrol hover:bg-brand-petrol-hover rounded-xl transition-all shadow-sm"
          >
            Adicionar lançamento
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {Object.entries(groupedByDate).map(([date, txs]) => {
            // Soma do dia (despesas subtraem, receitas somam)
            const dayTotal = txs.reduce((acc, t) => {
              if (t.type === 'income') return acc + t.amountCents;
              if (t.type === 'expense') return acc - t.amountCents;
              return acc;
            }, 0);

            return (
              <div
                key={date}
                className="motion-card bg-app-surface border border-app-border rounded-2xl overflow-hidden shadow-sm"
              >
                {/* Cabeçalho do Grupo de Data */}
                <div className="bg-app-canvas px-4 py-2.5 border-b border-app-border flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <Calendar className="w-3.5 h-3.5 text-app-accent" />
                    <span className="font-bold text-app-text dark:text-white">
                      {formatFriendlyDate(date)}
                    </span>
                    <span className="text-[11px] text-app-muted">
                      ({formatDateToBR(date)})
                    </span>
                  </div>

                  <div className="num-tabular font-bold text-[11px]">
                    <span className="text-app-muted mr-1">Total do dia:</span>
                    <span className={dayTotal >= 0 ? 'text-app-positive' : 'text-app-negative'}>
                      {dayTotal >= 0 ? '+' : ''}
                      {formatCentsToBRL(dayTotal)}
                    </span>
                  </div>
                </div>

                {/* Lista de Itens do Dia */}
                <div className="divide-y divide-app-border">
                  {txs.map((tx) => {
                    const isIncome = tx.type === 'income';
                    const isTransfer = tx.type === 'transfer';
                    const isPaid = tx.status === 'paid' || tx.status === 'received';
                    const overdue = isOverdue(tx.dueDate, tx.status);

                    let statusBadge = {
                      label: 'Pendente',
                      bg: 'bg-[#F59E0B]/10 text-app-warning',
                    };
                    if (overdue) {
                      statusBadge = { label: 'Atrasado', bg: 'bg-[#EF4444]/10 text-app-negative' };
                    } else if (isPaid) {
                      statusBadge = isIncome
                        ? { label: 'Recebido', bg: 'bg-[#10B981]/10 text-app-positive' }
                        : { label: 'Pago', bg: 'bg-[#10B981]/10 text-app-positive' };
                    }

                    return (
                      <div
                        key={tx.id}
                        onClick={() => setDetailTx(tx)}
                        className="p-3.5 sm:p-4 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors cursor-pointer group"
                      >
                        {/* Esquerda: Ícone & Detalhes */}
                        <div className="flex items-center gap-3 min-w-0">
                          {/* Botão de Toggle Pago Rápido */}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onTogglePaid(tx.id);
                            }}
                            className={`w-7 h-7 rounded-xl flex items-center justify-center transition-all shrink-0 ${
                              isPaid
                                ? 'bg-[#10B981] text-white shadow-sm'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-400 hover:text-app-positive hover:bg-[#10B981]/10 border border-slate-200 dark:border-slate-700'
                            }`}
                            title={isPaid ? 'Marcar como pendente' : 'Marcar como pago'}
                          >
                            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                          </button>

                          <div className="min-w-0">
                            <div className="font-bold text-xs sm:text-sm text-app-text dark:text-white truncate">
                              {tx.description}
                            </div>
                            <div className="text-[11px] text-app-muted flex flex-wrap items-center gap-1.5 mt-0.5">
                              <span className="font-semibold text-app-accent">
                                {tx.categoryName || 'Geral'}
                              </span>
                              <span>·</span>
                              <span>{tx.accountName || 'Conta'}</span>
                              {tx.totalInstallments && tx.totalInstallments > 1 && (
                                <>
                                  <span>·</span>
                                  <span className="text-app-warning font-bold num-tabular">
                                    {tx.installmentNumber}/{tx.totalInstallments}
                                  </span>
                                </>
                              )}
                              {tx.visibility === 'shared' && (
                                <>
                                  <span>·</span>
                                  <span className="text-app-accent font-semibold flex items-center gap-1">
                                    <Users className="w-3 h-3" />
                                    Casal
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Direita: Valor e Situação Escrita */}
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <div
                            className={`text-sm sm:text-base font-extrabold num-tabular ${
                              isIncome
                                ? 'text-app-positive'
                                : isTransfer
                                ? 'text-app-accent'
                                : 'text-app-text dark:text-white'
                            }`}
                          >
                            {isIncome ? '+' : isTransfer ? '' : '-'}
                            {formatCentsToBRL(tx.amountCents)}
                          </div>

                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${statusBadge.bg}`}
                          >
                            {statusBadge.label}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Painel Inferior de Detalhes ao Tocar no Lançamento */}
      <OverlayMotion>{detailTx && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-sm">
          <div
            className="fixed inset-0"
            onClick={() => setDetailTx(null)}
          />
          <div className="motion-sheet relative w-full max-w-lg bg-app-surface rounded-t-3xl sm:rounded-3xl border border-app-border shadow-2xl p-6 space-y-5 z-10">
            <div className="flex items-center justify-between border-b border-app-border pb-3">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-app-accent">
                  Detalhes do Lançamento
                </span>
                <h3 className="text-lg font-extrabold text-app-text dark:text-white mt-0.5">
                  {detailTx.description}
                </h3>
              </div>
              <button
                onClick={() => setDetailTx(null)}
                className="p-1.5 rounded-xl text-app-muted hover:text-app-text hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-app-canvas">
                <div className="text-[11px] text-app-muted">Valor</div>
                <div className="text-base font-extrabold num-tabular text-app-text dark:text-white mt-0.5">
                  {formatCentsToBRL(detailTx.amountCents)}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-app-canvas">
                <div className="text-[11px] text-app-muted">Situação</div>
                <div className="text-xs font-bold text-app-text dark:text-white mt-1">
                  {detailTx.status === 'paid'
                    ? 'Pago'
                    : detailTx.status === 'received'
                    ? 'Recebido'
                    : isOverdue(detailTx.dueDate, detailTx.status)
                    ? 'Atrasado'
                    : 'Pendente'}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-app-canvas">
                <div className="text-[11px] text-app-muted">Vencimento</div>
                <div className="font-semibold text-app-text dark:text-white mt-0.5">
                  {formatDateToBR(detailTx.dueDate)}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-app-canvas">
                <div className="text-[11px] text-app-muted">Categoria</div>
                <div className="font-semibold text-app-accent mt-0.5">
                  {detailTx.categoryName || 'Geral'}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-app-canvas col-span-2">
                <div className="text-[11px] text-app-muted">Conta Financeira</div>
                <div className="font-semibold text-app-text dark:text-white mt-0.5">
                  {detailTx.accountName || 'Conta Principal'}
                </div>
              </div>
            </div>

            {/* Ações */}
            <div className="flex flex-col sm:flex-row items-center gap-2 pt-2">
              <button
                onClick={() => {
                  onTogglePaid(detailTx.id);
                  setDetailTx(null);
                }}
                className="w-full sm:flex-1 h-11 flex items-center justify-center gap-2 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white text-xs font-bold transition-all shadow-sm"
              >
                <Check className="w-4 h-4 stroke-[2.5]" />
                <span>
                  {detailTx.status === 'paid' || detailTx.status === 'received'
                    ? 'Marcar como Pendente'
                    : 'Marcar como Pago'}
                </span>
              </button>

              <button
                onClick={() => {
                  const txToEdit = detailTx;
                  setDetailTx(null);
                  onEditTransaction(txToEdit);
                }}
                className="w-full sm:w-auto h-11 px-4 flex items-center justify-center gap-2 rounded-xl border border-app-border hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-app-text dark:text-slate-200 transition-colors"
              >
                <Edit2 className="w-4 h-4" />
                <span>Editar</span>
              </button>

              <button
                onClick={() => {
                  const idToDelete = detailTx.id;
                  const isRec = detailTx.isRecurring || (detailTx.totalInstallments && detailTx.totalInstallments > 1);
                  setDetailTx(null);
                  onDeleteTransaction(idToDelete, !!isRec);
                }}
                className="w-full sm:w-auto h-11 px-4 flex items-center justify-center gap-2 rounded-xl border border-[#EF4444]/30 hover:bg-[#EF4444]/10 text-xs font-bold text-app-negative transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                <span>Excluir</span>
              </button>
            </div>
          </div>
        </div>
      )}</OverlayMotion>
    </div>
  );
};
