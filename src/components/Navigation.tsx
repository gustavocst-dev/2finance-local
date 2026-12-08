/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  LayoutDashboard,
  ArrowLeftRight,
  Plus,
  Compass,
  MoreHorizontal,
  Sparkles,
  Users,
  User,
  LogOut,
  Shield,
} from 'lucide-react';
import { Logo } from './Logo';
import { useAuth } from '../context/AuthContext';
import { APP_CONFIG } from '../config/appConfig';

export type MainTab = 'dashboard' | 'transactions' | 'plan' | 'more';

interface NavigationProps {
  currentTab: MainTab;
  onTabChange: (tab: MainTab) => void;
  onOpenNewTransaction: () => void;
  onOpenAssistant: () => void;
  onOpenCoupleModal: () => void;
  pendingBillsCount?: number;
  overdueBillsCount?: number;
}

export const Navigation: React.FC<NavigationProps> = ({
  currentTab,
  onTabChange,
  onOpenNewTransaction,
  onOpenAssistant,
  onOpenCoupleModal,
  pendingBillsCount = 0,
  overdueBillsCount = 0,
}) => {
  const { user, space, viewMode, setViewMode, logout } = useAuth();

  const totalBadge = overdueBillsCount > 0 ? overdueBillsCount : pendingBillsCount;
  const isOverdue = overdueBillsCount > 0;

  return (
    <>
      {/* ==================== DESKTOP SIDEBAR ==================== */}
      <aside className="hidden lg:flex flex-col w-64 bg-app-surface border-r border-app-border h-screen sticky top-0 shrink-0 z-40 select-none">
        {/* Topo: Logo */}
        <div className="p-5 border-b border-app-border">
          <Logo size="md" />
        </div>

        {/* Seletor de Espaço (Meu espaço / Nosso espaço) */}
        <div className="p-4 border-b border-app-border">
          <div className="text-[11px] font-bold uppercase tracking-wider text-app-muted mb-2">
            Espaço de Finanças
          </div>
          <div className="grid grid-cols-2 gap-1 p-1 bg-app-canvas rounded-xl border border-app-border">
            <button
              onClick={() => setViewMode('me')}
              className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-semibold transition-all ${
                viewMode === 'me'
                  ? 'bg-app-surface text-app-accent shadow-sm'
                  : 'text-app-muted hover:text-app-text dark:hover:text-white'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              <span>Meu</span>
            </button>

            <button
              onClick={() => {
                if (!space || space.status !== 'active') {
                  onOpenCoupleModal();
                } else {
                  setViewMode('shared');
                }
              }}
              className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-semibold transition-all ${
                viewMode === 'shared'
                  ? 'bg-app-surface text-app-accent shadow-sm'
                  : 'text-app-muted hover:text-app-text dark:hover:text-white'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Nosso</span>
              {space?.status === 'active' && (
                <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />
              )}
            </button>
          </div>
        </div>

        {/* Botão Principal de Adicionar Lançamento */}
        <div className="p-4 pb-2">
          <button
            onClick={onOpenNewTransaction}
            className="w-full h-11 flex items-center justify-center gap-2 bg-brand-lime hover:bg-brand-lime-hover active:scale-[0.98] text-brand-ink text-sm font-bold rounded-xl shadow-md shadow-brand-ink/10 transition-all"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Adicionar Lançamento</span>
          </button>
        </div>

        {/* Links de Navegação */}
        <nav aria-label="Navegação principal" className="flex-1 px-3 py-2 space-y-1 overflow-y-auto">
          <button
            onClick={() => onTabChange('dashboard')}
            aria-current={currentTab === 'dashboard' ? 'page' : undefined}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
              currentTab === 'dashboard'
                ? 'bg-app-highlight text-app-accent'
                : 'text-app-muted hover:text-app-text hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800/50'
            }`}
          >
            <LayoutDashboard className="w-4 h-4" />
            <span>Início</span>
          </button>

          <button
            onClick={() => onTabChange('transactions')}
            aria-current={currentTab === 'transactions' ? 'page' : undefined}
            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
              currentTab === 'transactions'
                ? 'bg-app-highlight text-app-accent'
                : 'text-app-muted hover:text-app-text hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800/50'
            }`}
          >
            <div className="flex items-center gap-3">
              <ArrowLeftRight className="w-4 h-4" />
              <span>Lançamentos</span>
            </div>
            {totalBadge > 0 && (
              <span
                className={`text-[10px] num-tabular font-bold px-2 py-0.5 rounded-full ${
                  isOverdue
                    ? 'bg-[#EF4444]/15 text-app-negative'
                    : 'bg-[#F59E0B]/15 text-app-warning'
                }`}
              >
                {totalBadge}
              </span>
            )}
          </button>

          <button
            onClick={() => onTabChange('plan')}
            aria-current={currentTab === 'plan' ? 'page' : undefined}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
              currentTab === 'plan'
                ? 'bg-app-highlight text-app-accent'
                : 'text-app-muted hover:text-app-text hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800/50'
            }`}
          >
            <Compass className="w-4 h-4" />
            <span>Planejar</span>
          </button>

          <button
            onClick={onOpenAssistant}
            className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-app-text hover:bg-app-highlight transition-colors"
          >
            <Sparkles className="w-4 h-4 text-app-accent" />
            <span>Assistente 2finance</span>
          </button>

          <button
            onClick={() => onTabChange('more')}
            aria-current={currentTab === 'more' ? 'page' : undefined}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
              currentTab === 'more'
                ? 'bg-app-highlight text-app-accent'
                : 'text-app-muted hover:text-app-text hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800/50'
            }`}
          >
            <MoreHorizontal className="w-4 h-4" />
            <span>Mais</span>
          </button>
        </nav>

        {/* Rodapé da Sidebar: Usuário */}
        <div className="p-4 border-t border-app-border space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-brand-ink text-white flex items-center justify-center font-bold text-xs shrink-0">
                {user?.name?.charAt(0).toUpperCase() || 'U'}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-app-text dark:text-white truncate">
                  {user?.name}
                </div>
                <div className="text-[11px] text-app-muted truncate">
                  @{user?.username || 'usuario'}
                </div>
              </div>
            </div>

          </div>
        </div>
      </aside>

      {/* ==================== MOBILE BOTTOM BAR (4 ABAS + [+] CENTRAL) ==================== */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-dark-surface/95 backdrop-blur-md border-t border-app-border safe-bottom shadow-lg">
        <div className="max-w-md mx-auto grid grid-cols-5 items-center h-16 px-1">
          {/* Aba 1: Início */}
          <button
            onClick={() => onTabChange('dashboard')}
            aria-current={currentTab === 'dashboard' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center h-full gap-0.5 transition-colors ${
              currentTab === 'dashboard'
                ? 'text-app-accent'
                : 'text-app-muted hover:text-app-text'
            }`}
          >
            <LayoutDashboard className="w-5 h-5" />
            <span className="text-[10px] font-semibold">Início</span>
          </button>

          {/* Aba 2: Lançamentos */}
          <button
            onClick={() => onTabChange('transactions')}
            aria-current={currentTab === 'transactions' ? 'page' : undefined}
            className={`relative flex flex-col items-center justify-center h-full gap-0.5 transition-colors ${
              currentTab === 'transactions'
                ? 'text-app-accent'
                : 'text-app-muted hover:text-app-text'
            }`}
          >
            <div className="relative">
              <ArrowLeftRight className="w-5 h-5" />
              {totalBadge > 0 && (
                <span
                  className={`absolute -top-1 -right-2 w-3.5 h-3.5 rounded-full text-[9px] num-tabular font-bold flex items-center justify-center text-white ${
                    isOverdue ? 'bg-[#EF4444]' : 'bg-[#F59E0B]'
                  }`}
                >
                  {totalBadge}
                </span>
              )}
            </div>
            <span className="text-[10px] font-semibold">Lançamentos</span>
          </button>

          {/* Botão Central [+] Flutuante */}
          <div className="flex items-center justify-center">
            <button
              onClick={onOpenNewTransaction}
              className="w-12 h-12 rounded-2xl bg-brand-lime active:scale-95 text-brand-ink flex items-center justify-center shadow-lg shadow-brand-ink/15 transition-transform -mt-4 border-2 border-white dark:border-[#101827]"
              title="Novo Lançamento"
              aria-label="Adicionar lançamento"
            >
              <Plus className="w-6 h-6 stroke-[2.5]" />
            </button>
          </div>

          {/* Aba 3: Planejar (Orçamento & Caixinhas) */}
          <button
            onClick={() => onTabChange('plan')}
            aria-current={currentTab === 'plan' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center h-full gap-0.5 transition-colors ${
              currentTab === 'plan'
                ? 'text-app-accent'
                : 'text-app-muted hover:text-app-text'
            }`}
          >
            <Compass className="w-5 h-5" />
            <span className="text-[10px] font-semibold">Planejar</span>
          </button>

          {/* Aba 4: Mais */}
          <button
            onClick={() => onTabChange('more')}
            aria-current={currentTab === 'more' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center h-full gap-0.5 transition-colors ${
              currentTab === 'more'
                ? 'text-app-accent'
                : 'text-app-muted hover:text-app-text'
            }`}
          >
            <MoreHorizontal className="w-5 h-5" />
            <span className="text-[10px] font-semibold">Mais</span>
          </button>
        </div>
      </div>
    </>
  );
};
