import { OverlayMotion } from './OverlayMotion';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Landmark, Plus, Trash2, Edit2, Tag, Check, Sparkles } from 'lucide-react';
import { AccountType, Category, FinancialAccount } from '../types/finance';
import { formatCentsToBRL } from '../utils/currency';
import { CurrencyInput } from './CurrencyInput';

interface AccountsViewProps {
  accounts: FinancialAccount[];
  categories: Category[];
  onCreateAccount: (data: Omit<FinancialAccount, 'id' | 'userId' | 'createdAt' | 'currentBalanceCents'>) => Promise<void>;
  onDeleteAccount: (id: string) => Promise<void>;
  onCreateCategory: (data: Omit<Category, 'id' | 'userId'>) => Promise<void>;
  onDeleteCategory: (id: string) => Promise<void>;
  onSeedDemoData: () => Promise<void>;
}

export const AccountsView: React.FC<AccountsViewProps> = ({
  accounts,
  categories,
  onCreateAccount,
  onDeleteAccount,
  onCreateCategory,
  onDeleteCategory,
  onSeedDemoData,
}) => {
  // Modal de Conta
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [accName, setAccName] = useState('');
  const [accInstitution, setAccInstitution] = useState('');
  const [accType, setAccType] = useState<AccountType>('checking');
  const [accInitialBalanceCents, setAccInitialBalanceCents] = useState(0);

  // Modal de Categoria
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<'income' | 'expense'>('expense');
  const [catColor, setCatColor] = useState('#10B981');

  const [isSeeding, setIsSeeding] = useState(false);

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accName.trim()) return;
    await onCreateAccount({
      name: accName.trim(),
      institution: accInstitution.trim() || 'Banco',
      type: accType,
      initialBalanceCents: accInitialBalanceCents,
      color: '#06B6D4',
      isDefault: accounts.length === 0,
    });
    setIsAccountModalOpen(false);
    setAccName('');
    setAccInstitution('');
    setAccInitialBalanceCents(0);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    await onCreateCategory({
      name: catName.trim(),
      type: catType,
      icon: 'Tag',
      color: catColor,
    });
    setIsCategoryModalOpen(false);
    setCatName('');
  };

  const handleSeed = async () => {
    if (window.confirm('Deseja carregar exemplos realistas de lançamentos, orçamentos e caixinhas?')) {
      setIsSeeding(true);
      await onSeedDemoData();
      setIsSeeding(false);
    }
  };

  return (
    <div className="space-y-8 pb-12">
      {/* Top Banner */}
      <div className="motion-card bg-slate-900/80 border border-slate-800 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
            <Landmark className="w-5 h-5 text-cyan-400" />
            <span>Contas Financeiras & Categorias</span>
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Cadastre onde seu dinheiro está guardado e organize seus tipos de gastos e ganhos
          </p>
        </div>

        <button
          onClick={handleSeed}
          disabled={isSeeding}
          className="flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-emerald-300 bg-emerald-950/30 hover:bg-emerald-900/50 rounded-xl border border-emerald-500/30 transition-colors shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
          <span>{isSeeding ? 'Carregando...' : 'Carregar Dados de Exemplo'}</span>
        </button>
      </div>

      {/* Seção 1: Contas Financeiras */}
      <div className="motion-card bg-slate-900/80 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="p-4 sm:p-5 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-white uppercase tracking-wider">
              Contas Financeiras ({accounts.length})
            </h2>
            <p className="text-xs text-slate-400">Bancos, carteiras e contas digitais</p>
          </div>
          <button
            onClick={() => setIsAccountModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-xl transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nova Conta</span>
          </button>
        </div>

        <div className="divide-y divide-slate-800/80">
          {accounts.map((acc) => (
            <div
              key={acc.id}
              className="p-4 flex items-center justify-between gap-3 text-xs hover:bg-slate-850/40 transition-colors"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 font-bold shrink-0">
                  <Landmark className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-semibold text-white flex items-center gap-2">
                    <span>{acc.name}</span>
                    {acc.isDefault && (
                      <span className="text-[10px] font-mono text-cyan-400 bg-cyan-950/50 px-1.5 py-0.2 rounded border border-cyan-800/40">
                        Padrão
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {acc.institution} · Saldo inicial cadastrado: {formatCentsToBRL(acc.initialBalanceCents)}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button
                  onClick={() => onDeleteAccount(acc.id)}
                  disabled={accounts.length <= 1}
                  className="p-1.5 text-slate-500 hover:text-rose-400 rounded-lg hover:bg-slate-800 disabled:opacity-30 transition-colors"
                  title="Excluir conta"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Seção 2: Categorias de Despesas e Receitas */}
      <div className="motion-card bg-slate-900/80 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="p-4 sm:p-5 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-white uppercase tracking-wider">
              Categorias Cadastradas ({categories.length})
            </h2>
            <p className="text-xs text-slate-400">Classificação para orçamentos e relatórios</p>
          </div>
          <button
            onClick={() => setIsCategoryModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-xl transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nova Categoria</span>
          </button>
        </div>

        <div className="p-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
          {categories.map((cat) => (
            <div
              key={cat.id}
              className="p-3 bg-slate-950/60 border border-slate-800 rounded-xl flex items-center justify-between gap-2 text-xs hover:border-slate-700 transition-colors"
            >
              <div className="flex items-center gap-2 truncate">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: cat.color }}
                />
                <span className="font-medium text-slate-200 truncate">{cat.name}</span>
              </div>

              {!cat.isDefault && (
                <button
                  onClick={() => onDeleteCategory(cat.id)}
                  className="p-1 text-slate-500 hover:text-rose-400 transition-colors"
                  title="Excluir categoria"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Modal Criar Conta */}
      <OverlayMotion>{isAccountModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
          <div className="motion-panel bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-md shadow-2xl p-5 space-y-4">
            <h3 className="text-base font-bold text-white">Nova Conta Financeira</h3>
            <form onSubmit={handleSaveAccount} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">Nome da Conta:</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Nubank, Carteira Dinheiro, Itaú..."
                  value={accName}
                  onChange={(e) => setAccName(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">Instituição / Banco:</label>
                <input
                  type="text"
                  placeholder="Ex: Nubank, Bradesco, Carteira Física..."
                  value={accInstitution}
                  onChange={(e) => setAccInstitution(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">Saldo Inicial (R$):</label>
                <CurrencyInput
                  valueCents={accInitialBalanceCents}
                  onChangeCents={setAccInitialBalanceCents}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsAccountModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-400 hover:text-white"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-bold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-xl"
                >
                  Cadastrar Conta
                </button>
              </div>
            </form>
          </div>
        </div>
      )}</OverlayMotion>

      {/* Modal Criar Categoria */}
      <OverlayMotion>{isCategoryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
          <div className="motion-panel bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-md shadow-2xl p-5 space-y-4">
            <h3 className="text-base font-bold text-white">Nova Categoria</h3>
            <form onSubmit={handleSaveCategory} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">Nome da Categoria:</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Animais de Estimação, Viagens, Freelance..."
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">Tipo:</label>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setCatType('expense')}
                    className={`py-2 rounded-xl font-bold border transition-colors ${
                      catType === 'expense'
                        ? 'bg-rose-600/30 border-rose-500 text-rose-300'
                        : 'border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    Despesa
                  </button>
                  <button
                    type="button"
                    onClick={() => setCatType('income')}
                    className={`py-2 rounded-xl font-bold border transition-colors ${
                      catType === 'income'
                        ? 'bg-emerald-600/30 border-emerald-500 text-emerald-300'
                        : 'border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    Receita
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsCategoryModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-400 hover:text-white"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-bold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-xl"
                >
                  Salvar Categoria
                </button>
              </div>
            </form>
          </div>
        </div>
      )}</OverlayMotion>
    </div>
  );
};
