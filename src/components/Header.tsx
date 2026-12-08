/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Users,
  User,
  Sparkles,
  Sun,
  Moon,
  LogOut,
  HeartHandshake,
  Shield,
  Upload,
} from 'lucide-react';
import { Logo } from './Logo';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { MonthSelector } from './MonthSelector';

interface HeaderProps {
  currentMonth: string;
  onMonthChange: (m: string) => void;
  onOpenAssistant: () => void;
  onOpenCoupleModal: () => void;
  onOpenImportModal: () => void;
  showMobileAssistant?: boolean;
  userInitialMonth?: string;
  showMonthSelector?: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  currentMonth,
  onMonthChange,
  onOpenAssistant,
  onOpenCoupleModal,
  onOpenImportModal,
  showMobileAssistant = false,
  userInitialMonth,
  showMonthSelector = true,
}) => {
  const { user, space, viewMode, setViewMode, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);

  return (
    <header className="bg-app-surface/85 backdrop-blur-md border-b border-app-border sticky top-0 z-30 transition-all">
      {/* Linha Principal */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3">
        {/* Esquerda: Logo no Mobile (oculto no Desktop pois fica na Sidebar) */}
        <div className="flex items-center gap-3">
          <div className="lg:hidden">
            <Logo size="sm" />
          </div>
          <div className="hidden lg:block text-xs font-semibold text-app-muted">
            {viewMode === 'shared' ? 'Finanças Compartilhadas do Casal' : 'Suas Finanças Individuais'}
          </div>
        </div>

        {/* Centro: Seletor de Mês no Desktop */}
        {showMonthSelector && (
          <div className="hidden md:flex items-center">
            <MonthSelector
              currentMonth={currentMonth}
              onMonthChange={onMonthChange}
              startMonth={userInitialMonth}
            />
          </div>
        )}

        {/* Direita: Ações rápidas */}
        <div className="flex items-center gap-2">
          {showMobileAssistant && <button
            onClick={onOpenAssistant}
            className="flex lg:hidden items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-app-text bg-app-canvas hover:bg-app-highlight border border-app-border transition-colors"
            title="Abrir Assistente 2finance"
          >
            <Sparkles className="w-3.5 h-3.5 text-app-accent" />
            <span className="hidden sm:inline">Assistente</span>
          </button>}

          {/* Alternador de Tema */}
          <button
            onClick={toggleTheme}
            className="p-2 rounded-xl text-app-muted hover:text-app-text hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800 transition-colors"
            title={theme === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
            aria-label={theme === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </button>

          {/* Avatar e Menu */}
          <div className="relative">
            <button
              onClick={() => setIsProfileMenuOpen(!isProfileMenuOpen)}
              className="w-8 h-8 rounded-full bg-brand-ink text-white flex items-center justify-center text-xs font-bold ring-2 ring-transparent hover:ring-app-accent transition-all"
              title={user?.name || 'Perfil'}
            >
              {user?.name ? user.name.charAt(0).toUpperCase() : 'U'}
            </button>

            {isProfileMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setIsProfileMenuOpen(false)}
                />
                <div className="absolute right-0 mt-2 w-60 rounded-2xl bg-app-surface border border-app-border shadow-xl py-2 z-50 text-xs text-app-text dark:text-slate-200 animate-in fade-in slide-in-from-top-2 duration-150">
                  <div className="px-4 py-2.5 border-b border-app-border">
                    <div className="font-bold text-app-text dark:text-white truncate">
                      {user?.name}
                    </div>
                    <div className="text-[11px] text-app-accent font-medium truncate">
                      @{user?.username || 'usuario'}
                    </div>
                    <div className="text-[11px] text-app-muted truncate mt-0.5">
                      {user?.email}
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      setIsProfileMenuOpen(false);
                      onOpenCoupleModal();
                    }}
                    className="w-full text-left px-4 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center gap-2.5 transition-colors"
                  >
                    <HeartHandshake className="w-4 h-4 text-app-accent" />
                    <span>Espaço do Casal ({space?.status === 'active' ? 'Ativo' : 'Conectar'})</span>
                  </button>

                  <button
                    onClick={() => {
                      setIsProfileMenuOpen(false);
                      onOpenImportModal();
                    }}
                    className="w-full text-left px-4 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center gap-2.5 transition-colors"
                  >
                    <Upload className="w-4 h-4 text-app-positive" />
                    <span>Importar Extrato (PDF/CSV/OFX)</span>
                  </button>

                  <div className="border-t border-app-border my-1" />

                  <button
                    onClick={() => {
                      setIsProfileMenuOpen(false);
                      logout();
                    }}
                    className="w-full text-left px-4 py-2 text-app-negative hover:bg-rose-50 dark:hover:bg-rose-950/20 flex items-center gap-2.5 transition-colors"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Sair da Conta</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Linha 2 no Mobile: Seletor Meu Espaço / Nosso Espaço */}
      <div className="lg:hidden px-4 pb-2 pt-1 border-t border-slate-100 dark:border-slate-800/60 flex items-center justify-between gap-2">
        <div className="grid grid-cols-2 gap-1 p-0.5 w-full bg-app-canvas rounded-xl border border-app-border">
          <button
            onClick={() => setViewMode('me')}
            className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              viewMode === 'me'
                ? 'bg-app-surface text-app-accent shadow-sm'
                : 'text-app-muted'
            }`}
          >
            <User className="w-3.5 h-3.5" />
            <span>Meu espaço</span>
          </button>

          <button
            onClick={() => {
              if (!space || space.status !== 'active') {
                onOpenCoupleModal();
              } else {
                setViewMode('shared');
              }
            }}
            className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              viewMode === 'shared'
                ? 'bg-app-surface text-app-accent shadow-sm'
                : 'text-app-muted'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Nosso espaço</span>
            {space?.status === 'active' && (
              <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />
            )}
          </button>
        </div>
      </div>

      {/* Linha 3 no Mobile: Seletor de Mês (quando ativado) */}
      {showMonthSelector && (
        <div className="md:hidden px-4 pb-2.5 flex items-center justify-center">
          <MonthSelector
            currentMonth={currentMonth}
            onMonthChange={onMonthChange}
            startMonth={userInitialMonth}
          />
        </div>
      )}
    </header>
  );
};
