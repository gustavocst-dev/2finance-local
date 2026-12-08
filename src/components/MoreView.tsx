import { OverlayMotion } from './OverlayMotion';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Landmark,
  Tag,
  Upload,
  HeartHandshake,
  Shield,
  User,
  LogOut,
  Plus,
  Trash2,
  Check,
  Calendar,
  AlertTriangle,
} from 'lucide-react';
import { AccountType, Category, FinancialAccount } from '../types/finance';
import { formatCentsToBRL } from '../utils/currency';
import { formatDateToBR } from '../utils/date';
import { CurrencyInput } from './CurrencyInput';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { GoogleSignIn } from './GoogleSignIn';

interface MoreViewProps {
  accounts: FinancialAccount[];
  categories: Category[];
  onCreateAccount: (data: Omit<FinancialAccount, 'id' | 'userId' | 'createdAt' | 'currentBalanceCents'>) => Promise<void>;
  onDeleteAccount: (id: string) => Promise<void>;
  onCreateCategory: (data: Omit<Category, 'id' | 'userId'>) => Promise<void>;
  onDeleteCategory: (id: string) => Promise<void>;
  onOpenCoupleModal: () => void;
  onOpenImportModal: () => void;
  onSeedDemoData: () => Promise<void>;
}

export const MoreView: React.FC<MoreViewProps> = ({
  accounts,
  categories,
  onCreateAccount,
  onDeleteAccount,
  onCreateCategory,
  onDeleteCategory,
  onOpenCoupleModal,
  onOpenImportModal,
  onSeedDemoData,
}) => {
  const { user, space, logout, logoutAll, updateProfile, linkGoogle } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const [activeSection, setActiveSection] = useState<'accounts' | 'categories' | 'profile' | 'security'>('accounts');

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
  const [catColor, setCatColor] = useState('#3563FF');

  // Edição de Perfil
  const [profileName, setProfileName] = useState(user?.name || '');
  const [profileUsername, setProfileUsername] = useState(user?.username || '');
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState('');

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accName.trim()) return;
    await onCreateAccount({
      name: accName.trim(),
      institution: accInstitution.trim() || 'Banco',
      type: accType,
      initialBalanceCents: accInitialBalanceCents,
      color: '#3563FF',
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

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await updateProfile({
        name: profileName.trim(),
        username: profileUsername.trim().replace(/^@/, ''),
      });
      setIsEditingProfile(false);
      setFeedbackMsg('Perfil atualizado com sucesso!');
      setTimeout(() => setFeedbackMsg(''), 3000);
    } catch (err: any) {
      alert(err.message || 'Erro ao atualizar perfil.');
    }
  };

  const handleLogoutAll = async () => {
    if (window.confirm('Deseja realmente desconectar de todos os dispositivos? Todas as sessões ativas serão encerradas no servidor.')) {
      await logoutAll();
    }
  };

  return (
    <div className="space-y-6 pb-24 lg:pb-12 max-w-6xl mx-auto">
      {/* Top Header */}
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold text-app-text dark:text-white tracking-tight">
          Mais Opções & Configurações
        </h1>
        <p className="text-xs sm:text-sm text-app-muted mt-0.5">
          Gerenciamento de contas, categorias, importação de extratos e segurança da conta
        </p>
      </div>

      {feedbackMsg && (
        <div className="p-3.5 rounded-xl bg-[#10B981]/10 border border-[#10B981]/20 text-app-positive text-xs font-semibold">
          {feedbackMsg}
        </div>
      )}

      {/* Menu Segmentado de Seções */}
      <div className="flex items-center gap-1.5 p-1 bg-app-surface rounded-2xl border border-app-border overflow-x-auto no-scrollbar shadow-sm">
        {[
          { id: 'accounts', label: 'Contas Financeiras', icon: Landmark },
          { id: 'categories', label: 'Categorias', icon: Tag },
          { id: 'profile', label: 'Minha Conta', icon: User },
          { id: 'security', label: 'Segurança & Sessão', icon: Shield },
        ].map((sec) => {
          const Icon = sec.icon;
          const isActive = activeSection === sec.id;
          return (
            <button
              key={sec.id}
              onClick={() => setActiveSection(sec.id as any)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                isActive
                  ? 'bg-brand-petrol text-white shadow-sm'
                  : 'text-app-muted hover:text-app-text'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{sec.label}</span>
            </button>
          );
        })}
      </div>

      {/* Ações Especiais Rápidas */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <button
          onClick={onOpenCoupleModal}
          className="motion-card p-4 rounded-2xl bg-app-surface border border-app-border hover:border-app-accent shadow-sm flex items-center justify-between transition-all group"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-app-accent/10 text-app-accent flex items-center justify-center">
              <HeartHandshake className="w-5 h-5" />
            </div>
            <div className="text-left">
              <div className="text-xs font-bold text-app-text dark:text-white">Espaço do Casal</div>
              <div className="text-[11px] text-app-muted">
                {space?.status === 'active' ? 'Conectado ao parceiro(a)' : 'Convidar ou entrar com código'}
              </div>
            </div>
          </div>
          <span className="text-xs font-bold text-app-accent">Acessar</span>
        </button>

        <button
          onClick={onOpenImportModal}
          className="motion-card p-4 rounded-2xl bg-app-surface border border-app-border hover:border-app-accent shadow-sm flex items-center justify-between transition-all group"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#10B981]/10 text-app-positive flex items-center justify-center">
              <Upload className="w-5 h-5" />
            </div>
            <div className="text-left">
              <div className="text-xs font-bold text-app-text dark:text-white">Importar Extrato via Chat (PDF/CSV/OFX)</div>
              <div className="text-[11px] text-app-muted">
                Extração local segura com sanitização de dados e prévia interativa
              </div>
            </div>
          </div>
          <span className="text-xs font-bold text-app-positive">Importar</span>
        </button>
      </div>

      {/* ==================== SEÇÃO 1: CONTAS FINANCEIRAS ==================== */}
      {activeSection === 'accounts' && (
        <div className="motion-card bg-app-surface border border-app-border rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-app-border pb-3">
            <div>
              <h2 className="text-sm font-bold text-app-text dark:text-white">
                Contas Bancárias e Carteiras
              </h2>
              <p className="text-[11px] text-app-muted">
                O saldo das contas é independente do dinheiro guardado em caixinhas
              </p>
            </div>

            <button
              onClick={() => setIsAccountModalOpen(true)}
              className="h-9 px-3 flex items-center gap-1.5 rounded-xl bg-brand-petrol text-white text-xs font-bold hover:bg-brand-petrol-hover"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nova Conta</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {accounts.map((acc) => (
              <div
                key={acc.id}
                className="p-4 rounded-xl bg-app-canvas border border-app-border space-y-2"
              >
                <div className="flex items-center justify-between">
                  <div className="font-bold text-xs text-app-text dark:text-white">
                    {acc.name}
                  </div>
                  <button
                    onClick={() => onDeleteAccount(acc.id)}
                    className="p-1 rounded text-app-muted hover:text-app-negative"
                    title="Excluir conta"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="text-[11px] text-app-muted">
                  {acc.institution} · {acc.type === 'checking' ? 'Corrente' : acc.type === 'savings' ? 'Poupança' : 'Carteira'}
                </div>
                <div className="text-base font-extrabold num-tabular text-app-text dark:text-white pt-1">
                  {formatCentsToBRL(acc.currentBalanceCents)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ==================== SEÇÃO 2: CATEGORIAS ==================== */}
      {activeSection === 'categories' && (
        <div className="motion-card bg-app-surface border border-app-border rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-app-border pb-3">
            <div>
              <h2 className="text-sm font-bold text-app-text dark:text-white">
                Categorias de Receitas e Despesas
              </h2>
              <p className="text-[11px] text-app-muted">
                Organize seus lançamentos por tipo de gasto ou entrada
              </p>
            </div>

            <button
              onClick={() => setIsCategoryModalOpen(true)}
              className="h-9 px-3 flex items-center gap-1.5 rounded-xl bg-brand-petrol text-white text-xs font-bold hover:bg-brand-petrol-hover"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nova Categoria</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
            {categories.map((cat) => (
              <div
                key={cat.id}
                className="p-3 rounded-xl bg-app-canvas border border-app-border flex items-center justify-between text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: cat.color }}
                  />
                  <span className="font-semibold text-app-text dark:text-white truncate">
                    {cat.name}
                  </span>
                </div>
                <button
                  onClick={() => onDeleteCategory(cat.id)}
                  className="p-1 text-app-muted hover:text-app-negative shrink-0"
                  title="Excluir categoria"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ==================== SEÇÃO 3: MINHA CONTA ==================== */}
      {activeSection === 'profile' && (
        <div className="motion-card bg-app-surface border border-app-border rounded-2xl p-5 shadow-sm space-y-4">
          <div className="border-b border-app-border pb-3">
            <h2 className="text-sm font-bold text-app-text dark:text-white">
              Dados da Conta de Acesso
            </h2>
            <p className="text-[11px] text-app-muted">
              Sua identidade no 2finance
            </p>
          </div>

          <form onSubmit={handleUpdateProfile} className="space-y-4 max-w-md text-xs">
            <div>
              <label className="block font-bold text-app-text dark:text-slate-300 mb-1">
                Nome:
              </label>
              <input
                type="text"
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-app-canvas border border-app-border text-xs font-semibold text-app-text dark:text-white focus:outline-none focus:border-app-accent"
              />
            </div>

            <div>
              <label className="block font-bold text-app-text dark:text-slate-300 mb-1">
                Nome de Usuário (@usuario):
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-app-accent">
                  @
                </span>
                <input
                  type="text"
                  value={profileUsername}
                  onChange={(e) => setProfileUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                  className="w-full h-10 pl-7 pr-3 rounded-xl bg-app-canvas border border-app-border text-xs font-bold text-app-text dark:text-white focus:outline-none focus:border-app-accent"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-app-text dark:text-slate-300 mb-1">
                E-mail Pessoal:
              </label>
              <input
                type="email"
                disabled
                value={user?.email || ''}
                className="w-full h-10 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 border border-app-border text-xs font-medium text-app-muted cursor-not-allowed"
              />
            </div>

            <div>
              <label className="block font-bold text-app-text dark:text-slate-300 mb-1">
                Início do Histórico (Mês de cadastro):
              </label>
              <input
                type="text"
                disabled
                value={user?.initialMonth || '2026-11'}
                className="w-full h-10 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 border border-app-border text-xs font-medium text-app-muted cursor-not-allowed"
              />
            </div>

            <button
              type="submit"
              className="h-10 px-4 rounded-xl bg-brand-petrol hover:bg-brand-petrol-hover text-white text-xs font-bold transition-all shadow-sm"
            >
              Salvar Alterações
            </button>
          </form>
        </div>
      )}

      {/* ==================== SEÇÃO 4: SEGURANÇA & SESSÕES ==================== */}
      {activeSection === 'security' && (
        <div className="motion-card bg-app-surface border border-app-border rounded-2xl p-5 shadow-sm space-y-5">
          <div className="border-b border-app-border pb-3">
            <h2 className="text-sm font-bold text-app-text dark:text-white">
              Segurança e Gestão de Sessões
            </h2>
            <p className="text-[11px] text-app-muted">
              Controle de acesso aos seus dados financeiros
            </p>
          </div>

          <div className="space-y-4 max-w-lg text-xs">
            <div className="p-4 rounded-xl bg-app-canvas border border-app-border space-y-2">
              <div className="font-bold text-app-text dark:text-white flex items-center gap-2">
                <Shield className="w-4 h-4 text-app-accent" />
                <span>Criptografia e Armazenamento</span>
              </div>
              <p className="text-[11px] text-app-muted">
                Suas senhas são criptografadas no servidor utilizando `scrypt` com salting criptográfico aleatório. Nenhum dado financeiro é exposto publicamente.
              </p>
            </div>

            {user?.googleLinked
              ? <p className="font-semibold text-app-positive">Conta Google vinculada</p>
              : <GoogleSignIn link onCredential={linkGoogle} />}

            <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
              <button
                onClick={logout}
                className="w-full sm:flex-1 h-11 flex items-center justify-center gap-2 rounded-xl border border-app-border hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-app-text dark:text-white transition-colors"
              >
                <LogOut className="w-4 h-4 text-app-muted" />
                <span>Sair deste Dispositivo</span>
              </button>

              <button
                onClick={handleLogoutAll}
                className="w-full sm:flex-1 h-11 flex items-center justify-center gap-2 rounded-xl bg-[#EF4444]/10 hover:bg-[#EF4444]/20 text-xs font-bold text-app-negative border border-[#EF4444]/30 transition-colors"
              >
                <AlertTriangle className="w-4 h-4" />
                <span>Sair de Todos os Dispositivos</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Criação de Conta */}
      <OverlayMotion>{isAccountModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <form
            onSubmit={handleSaveAccount}
            className="motion-panel w-full max-w-md bg-app-surface rounded-3xl p-6 space-y-4 border border-app-border shadow-2xl text-xs"
          >
            <h3 className="text-base font-extrabold text-app-text dark:text-white">
              Nova Conta Financeira
            </h3>

            <div className="space-y-1">
              <label className="font-semibold text-app-text dark:text-slate-300">Nome da Conta:</label>
              <input
                type="text"
                required
                placeholder="Ex: Conta Principal Nubank"
                value={accName}
                onChange={(e) => setAccName(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-app-canvas border border-app-border text-xs font-bold text-app-text dark:text-white focus:outline-none focus:border-app-accent"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-app-text dark:text-slate-300">Instituição / Banco:</label>
              <input
                type="text"
                placeholder="Ex: Nubank, Itaú, Carteira"
                value={accInstitution}
                onChange={(e) => setAccInstitution(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-app-canvas border border-app-border text-xs font-medium text-app-text dark:text-white focus:outline-none focus:border-app-accent"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-app-text dark:text-slate-300">Tipo de Conta:</label>
              <select
                value={accType}
                onChange={(e) => setAccType(e.target.value as any)}
                className="w-full h-10 px-3 rounded-xl bg-app-canvas border border-app-border text-xs font-semibold text-app-text dark:text-white focus:outline-none focus:border-app-accent"
              >
                <option value="checking">Conta Corrente</option>
                <option value="wallet">Carteira Física</option>
                <option value="savings">Poupança</option>
                <option value="investment">Investimentos</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-app-text dark:text-slate-300">Saldo Inicial:</label>
              <CurrencyInput
                valueCents={accInitialBalanceCents}
                onChangeCents={setAccInitialBalanceCents}
                className="w-full h-10 px-3 rounded-xl bg-app-canvas border border-app-border text-xs font-bold text-app-text dark:text-white focus:outline-none focus:border-app-accent"
              />
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="submit"
                className="flex-1 h-10 rounded-xl bg-brand-petrol hover:bg-brand-petrol-hover text-white font-bold"
              >
                Salvar Conta
              </button>
              <button
                type="button"
                onClick={() => setIsAccountModalOpen(false)}
                className="h-10 px-4 rounded-xl border border-app-border text-app-muted"
              >
                Cancelar
              </button>
            </div>
          </form>
        </div>
      )}</OverlayMotion>

      {/* Modal de Criação de Categoria */}
      <OverlayMotion>{isCategoryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <form
            onSubmit={handleSaveCategory}
            className="motion-panel w-full max-w-md bg-app-surface rounded-3xl p-6 space-y-4 border border-app-border shadow-2xl text-xs"
          >
            <h3 className="text-base font-extrabold text-app-text dark:text-white">
              Nova Categoria
            </h3>

            <div className="space-y-1">
              <label className="font-semibold text-app-text dark:text-slate-300">Nome da Categoria:</label>
              <input
                type="text"
                required
                placeholder="Ex: Cursos, Pets, etc."
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-app-canvas border border-app-border text-xs font-bold text-app-text dark:text-white focus:outline-none focus:border-app-accent"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-app-text dark:text-slate-300">Tipo:</label>
              <select
                value={catType}
                onChange={(e) => setCatType(e.target.value as any)}
                className="w-full h-10 px-3 rounded-xl bg-app-canvas border border-app-border text-xs font-semibold text-app-text dark:text-white focus:outline-none focus:border-app-accent"
              >
                <option value="expense">Despesa</option>
                <option value="income">Receita</option>
              </select>
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="submit"
                className="flex-1 h-10 rounded-xl bg-brand-petrol hover:bg-brand-petrol-hover text-white font-bold"
              >
                Salvar Categoria
              </button>
              <button
                type="button"
                onClick={() => setIsCategoryModalOpen(false)}
                className="h-10 px-4 rounded-xl border border-app-border text-app-muted"
              >
                Cancelar
              </button>
            </div>
          </form>
        </div>
      )}</OverlayMotion>
    </div>
  );
};
