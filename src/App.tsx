/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { lazy, Suspense, useState, useLayoutEffect, useRef } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { Header } from './components/Header';
import { Navigation, MainTab } from './components/Navigation';
import { DashboardView } from './components/DashboardView';
import { TransactionsView } from './components/TransactionsView';
import { BudgetView } from './components/BudgetView';
import { CaixinhasView } from './components/CaixinhasView';
import { MoreView } from './components/MoreView';
import { ComparatorsView } from './components/ComparatorsView';
import { PlanningView } from './components/PlanningView';

import { TransactionModal } from './components/TransactionModal';
import { CaixinhaModal } from './components/CaixinhaModal';
import { AssistantDrawer } from './components/AssistantDrawer';
import { CoupleSpaceModal } from './components/CoupleSpaceModal';
import { AuthModal } from './components/AuthModal';

import { apiRequest } from './services/api';
import { getCurrentMonth } from './utils/date';
import {
  BudgetComparison,
  Caixinha,
  Category,
  CoupleBalanceSummary,
  FinancialAccount,
  MarketRates,
  MonthSummary,
  Transaction,
} from './types/finance';
import { APP_CONFIG } from './config/appConfig';

interface DashboardData {
  summary: MonthSummary | null;
  budgetComparison: BudgetComparison[];
  coupleBalance: CoupleBalanceSummary | null;
  marketRates: MarketRates | null;
  transactions: Transaction[];
  caixinhas: Caixinha[];
  accounts: FinancialAccount[];
  categories: Category[];
}

const EMPTY_DASHBOARD: DashboardData = {
  summary: null, budgetComparison: [], coupleBalance: null, marketRates: null,
  transactions: [], caixinhas: [], accounts: [], categories: [],
};

const comparatorsPath = '/planejar/comparadores';
const projectsPath = '/planejar/projetos';
const ProjectsView = lazy(() => import('./components/ProjectsView').then(module => ({ default: module.ProjectsView })));
const pathWithoutTrailingSlash = () => window.location.pathname.replace(/\/$/, '');
const atComparators = () => pathWithoutTrailingSlash() === comparatorsPath;
const atProjects = () => [projectsPath, '/projetos'].includes(pathWithoutTrailingSlash());
const planningTabs = {
  budget: 'Orçamento Mensal',
  caixinhas: 'Caixinhas & Simulador',
  property: 'Imóveis',
  comparators: 'Comparadores',
  projects: 'Projetos',
} as const;
type PlanningTab = keyof typeof planningTabs;

function MainApp() {
  const { user, isLoading } = useAuth();
  // Se o usuário não estiver autenticado, exibe a tela de login/cadastro
  if (isLoading) {
    return (
      <div className="min-h-screen bg-app-canvas text-app-muted flex items-center justify-center text-xs font-semibold">
        Carregando {APP_CONFIG.name}...
      </div>
    );
  }

  if (!user) {
    return <AuthModal isOpen={true} />;
  }

  return <FinanceApp key={user.id} user={user} />;
}

function FinanceApp({ user }: { user: NonNullable<ReturnType<typeof useAuth>['user']> }) {
  const { viewMode, space } = useAuth();

  // Mês selecionado dinamicamente com base na data atual do usuário
  const [currentMonth, setCurrentMonth] = useState<string>(getCurrentMonth());
  const [currentTab, setCurrentTab] = useState<MainTab>(() => atComparators() || atProjects() ? 'plan' : 'dashboard');
  const [planSubTab, setPlanSubTab] = useState<PlanningTab>(() => atComparators() ? 'comparators' : atProjects() ? 'projects' : 'budget');
  useLayoutEffect(() => {
    const path = pathWithoutTrailingSlash();
    const selectedPath = currentTab === 'plan' && (planSubTab === 'comparators' ? comparatorsPath : planSubTab === 'projects' ? projectsPath : '');
    if (selectedPath && selectedPath !== path) {
      window.history.replaceState(null, '', selectedPath);
    } else if (!selectedPath && (atProjects() || atComparators())) {
      window.history.replaceState(null, '', '/');
    }
  }, [currentTab, planSubTab]);

  const scope = JSON.stringify([user?.id, currentMonth, viewMode, space?.id, space?.status]);
  const [loaded, setLoaded] = useState<{ scope: string; data: DashboardData } | null>(null);
  const [loadError, setLoadError] = useState('');
  const request = useRef<{ scope: string; controller?: AbortController } | null>(null);
  const { summary, budgetComparison, coupleBalance, marketRates, transactions, caixinhas, accounts, categories } =
    loaded?.scope === scope ? loaded.data : EMPTY_DASHBOARD;

  // Filtros de navegação cruzada para lançamentos
  const [txSubTab, setTxSubTab] = useState<'all' | 'pending' | 'overdue' | 'paid'>('all');
  const [txFilterCatId, setTxFilterCatId] = useState<string>('all');

  // Estados dos Modais
  const [isTxModalOpen, setIsTxModalOpen] = useState(false);
  const [newTxType, setNewTxType] = useState<'income' | 'expense'>('expense');
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  const [isCaixinhaModalOpen, setIsCaixinhaModalOpen] = useState(false);
  const [editingCaixinha, setEditingCaixinha] = useState<Caixinha | null>(null);

  const [isAssistantOpen, setIsAssistantOpen] = useState(false);
  const [assistantProject, setAssistantProject] = useState<{ id: string; name: string; scope: string } | null>(null);
  const assistantScope = JSON.stringify([viewMode, space?.id, space?.status]);
  const activeAssistantProject = assistantProject?.scope === assistantScope ? assistantProject : null;
  const [assistantImportHint, setAssistantImportHint] = useState(false);
  const [isCoupleModalOpen, setIsCoupleModalOpen] = useState(false);

  const openAssistantImportMode = () => {
    setAssistantImportHint(true);
    setIsAssistantOpen(true);
  };

  const loadData = async () => {
    if (request.current?.scope !== scope) return;
    request.current.controller?.abort();
    const controller = new AbortController();
    request.current.controller = controller;
    const options = { signal: controller.signal };
    const query = new URLSearchParams({ month: currentMonth, viewMode });
    setLoadError('');
    try {
      const [summaryData, { transactions }, { caixinhas }, { accounts }, { categories }] = await Promise.all([
        apiRequest<Pick<DashboardData, 'summary' | 'budgetComparison' | 'coupleBalance' | 'marketRates'>>(`/api/summary?${query}`, options),
        apiRequest<{ transactions: Transaction[] }>(`/api/transactions?${query}`, options),
        apiRequest<{ caixinhas: Caixinha[] }>(`/api/caixinhas?viewMode=${viewMode}`, options),
        apiRequest<{ accounts: FinancialAccount[] }>('/api/accounts', options),
        apiRequest<{ categories: Category[] }>('/api/categories', options),
      ]);
      if (!controller.signal.aborted) {
        setLoaded({ scope, data: { ...summaryData, transactions, caixinhas, accounts, categories } });
      }
    } catch {
      if (!controller.signal.aborted) setLoadError('Não foi possível carregar os dados financeiros.');
    }
  };

  useLayoutEffect(() => {
    request.current = { scope };
    void loadData();
    return () => {
      request.current?.controller?.abort();
      request.current = null;
    };
  }, [scope]);

  // --- Handlers de Transações ---
  const handleSaveTransaction = async (
    txData: any,
    isInstallment?: boolean,
    totalInstallments?: number,
    applyToFuture?: boolean
  ) => {
    if (txData.id) {
      // Edição
      await apiRequest(`/api/transactions/${txData.id}`, {
        method: 'PUT',
        body: JSON.stringify({ ...txData, applyToFutureRecurrences: applyToFuture }),
      });
    } else if (isInstallment && totalInstallments && totalInstallments > 1) {
      // Criação de parcelamento
      await apiRequest('/api/transactions/installments', {
        method: 'POST',
        body: JSON.stringify({ ...txData, totalInstallments }),
      });
    } else {
      // Criação normal
      await apiRequest('/api/transactions', {
        method: 'POST',
        body: JSON.stringify(txData),
      });
    }
    await loadData();
  };

  const handleTogglePaid = async (id: string) => {
    await apiRequest(`/api/transactions/${id}/toggle-paid`, { method: 'PUT' });
    await loadData();
  };

  const handleDeleteTransaction = async (id: string, isRecurring?: boolean) => {
    let deleteFuture = false;
    if (isRecurring) {
      deleteFuture = window.confirm(
        'Este lançamento faz parte de uma série/parcelamento. Deseja excluir também as ocorrências futuras?'
      );
    } else {
      if (!window.confirm('Tem certeza que deseja excluir este lançamento?')) return;
    }

    await apiRequest(`/api/transactions/${id}?deleteFuture=${deleteFuture}`, { method: 'DELETE' });
    await loadData();
  };

  // --- Handlers de Caixinhas ---
  const handleSaveCaixinha = async (cxData: any, id?: string) => {
    if (id) {
      await apiRequest(`/api/caixinhas/${id}`, {
        method: 'PUT',
        body: JSON.stringify(cxData),
      });
    } else {
      await apiRequest('/api/caixinhas', {
        method: 'POST',
        body: JSON.stringify(cxData),
      });
    }
    await loadData();
  };

  const handleCaixinhaQuickAction = async (
    caixinhaId: string,
    action: 'deposit' | 'withdraw',
    amountCents: number,
    accountId: string
  ) => {
    await apiRequest(`/api/caixinhas/${caixinhaId}/action`, {
      method: 'POST',
      body: JSON.stringify({ action, amountCents, accountId }),
    });
    await loadData();
  };

  const handleDeleteCaixinha = async (id: string) => {
    if (!window.confirm('Tem certeza que deseja excluir esta caixinha?')) return;
    await apiRequest(`/api/caixinhas/${id}`, { method: 'DELETE' });
    await loadData();
  };

  // --- Handlers de Orçamento ---
  const handleSetBudget = async (categoryId: string, plannedAmountCents: number) => {
    await apiRequest('/api/budgets', {
      method: 'POST',
      body: JSON.stringify({
        month: currentMonth,
        categoryId,
        plannedAmountCents,
      }),
    });
    await loadData();
  };

  const handleCopyBudgetFromPrevious = async (currM: string, prevM: string) => {
    await apiRequest('/api/budgets/copy-previous', {
      method: 'POST',
      body: JSON.stringify({ currentMonth: currM, previousMonth: prevM }),
    });
    await loadData();
  };

  // --- Handlers de Contas e Categorias ---
  const handleCreateAccount = async (data: any) => {
    await apiRequest('/api/accounts', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    await loadData();
  };

  const handleDeleteAccount = async (id: string) => {
    if (!window.confirm('Deseja excluir esta conta financeira?')) return;
    await apiRequest(`/api/accounts/${id}`, { method: 'DELETE' });
    await loadData();
  };

  const handleCreateCategory = async (data: any) => {
    await apiRequest('/api/categories', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    await loadData();
  };

  const handleDeleteCategory = async (id: string) => {
    if (!window.confirm('Deseja excluir esta categoria?')) return;
    await apiRequest(`/api/categories/${id}`, { method: 'DELETE' });
    await loadData();
  };

  const handleSeedDemoData = async () => {
    await apiRequest('/api/demo/seed', {
      method: 'POST',
      body: JSON.stringify({ confirmReplace: true }),
    });
    await loadData();
  };

  // Navegação cruzada interativa ao clicar em cards do Dashboard
  const navigateToFilteredTransactions = (
    subTabFilter: 'all' | 'pending' | 'overdue' | 'paid' = 'all',
    catId: string = 'all'
  ) => {
    setTxSubTab(subTabFilter);
    setTxFilterCatId(catId);
    setCurrentTab('transactions');
  };

  return (
    <div className="min-h-screen bg-app-canvas text-app-text dark:text-slate-100 flex flex-col lg:flex-row font-sans selection:bg-app-accent/20 selection:text-app-accent transition-colors">
      {/* Navegação: Sidebar fixa no Desktop e Barra Inferior no Mobile */}
      <Navigation
        currentTab={currentTab}
        onTabChange={setCurrentTab}
        onOpenNewTransaction={() => {
          setEditingTx(null);
          setIsTxModalOpen(true);
        }}
        onOpenAssistant={() => setIsAssistantOpen(true)}
        onOpenCoupleModal={() => setIsCoupleModalOpen(true)}
        pendingBillsCount={summary?.pendingBillsCount || 0}
        overdueBillsCount={summary?.overdueBillsCount || 0}
      />

      {/* Área Principal de Conteúdo */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Header no topo */}
        <Header
          currentMonth={currentMonth}
          onMonthChange={setCurrentMonth}
          onOpenAssistant={() => setIsAssistantOpen(true)}
          onOpenCoupleModal={() => setIsCoupleModalOpen(true)}
          onOpenImportModal={openAssistantImportMode}
          userInitialMonth={user?.initialMonth}
          showMonthSelector={currentTab !== 'more' && currentTab !== 'dashboard'}
          showMobileAssistant={currentTab !== 'dashboard'}
        />

        {/* Conteúdo Dinâmico por Aba */}
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6">
          {loadError && (
            <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-amber-100 p-3 text-sm text-amber-950">
              <span>{loadError}</span>
              <button className="font-bold underline" onClick={() => void loadData()}>Tentar novamente</button>
            </div>
          )}
          {currentTab === 'dashboard' && (
            <DashboardView
              summary={summary}
              budgetComparison={budgetComparison}
              coupleBalance={coupleBalance}
              marketRates={marketRates}
              transactions={transactions}
              caixinhas={caixinhas}
              accounts={accounts}
              currentMonth={currentMonth}
              onMonthChange={setCurrentMonth}
              onNavigateToTransactions={navigateToFilteredTransactions}
              onNavigateToPlan={(subTab) => {
                setCurrentTab('plan');
                if (subTab) setPlanSubTab(subTab);
              }}
              onNavigateToMore={() => setCurrentTab('more')}
              onOpenNewTransaction={(type = 'expense') => {
                setNewTxType(type);
                setEditingTx(null);
                setIsTxModalOpen(true);
              }}
              onOpenAssistant={() => setIsAssistantOpen(true)}
              onTogglePaid={handleTogglePaid}
            />
          )}

          {currentTab === 'transactions' && (
            <TransactionsView
              transactions={transactions}
              categories={categories}
              accounts={accounts}
              initialSubTab={txSubTab}
              initialCategoryId={txFilterCatId}
              onOpenNewTransaction={() => {
                setEditingTx(null);
                setIsTxModalOpen(true);
              }}
              onEditTransaction={(tx) => {
                setEditingTx(tx);
                setIsTxModalOpen(true);
              }}
              onDeleteTransaction={handleDeleteTransaction}
              onTogglePaid={handleTogglePaid}
            />
          )}

          {currentTab === 'plan' && (
            <div className="space-y-6">
              <div className="grid gap-3">
                <h1 className="text-xl font-extrabold tracking-tight text-app-text sm:text-2xl">Planejamento Financeiro</h1>
                <nav aria-label="Áreas de Planejar"
                  className="grid grid-cols-2 gap-1 rounded-2xl border border-app-border bg-app-surface p-1 shadow-sm sm:flex sm:flex-wrap sm:justify-self-start">
                  {(Object.keys(planningTabs) as PlanningTab[]).map(tab => (
                    <button type="button" key={tab} onClick={() => setPlanSubTab(tab)} aria-current={planSubTab === tab ? 'page' : undefined}
                      className={`min-h-10 rounded-xl px-2 py-2 text-xs font-bold leading-tight transition-colors sm:px-4 ${planSubTab === tab
                        ? 'bg-brand-petrol text-white shadow-sm' : 'text-app-muted hover:text-app-text'}`}>
                      {planningTabs[tab]}
                    </button>
                  ))}
                </nav>
              </div>

              {planSubTab === 'budget' && (
                <BudgetView
                  currentMonth={currentMonth}
                  categories={categories}
                  budgetComparison={budgetComparison}
                  onSetBudget={handleSetBudget}
                  onCopyFromPrevious={handleCopyBudgetFromPrevious}
                />
              )}
              {planSubTab === 'caixinhas' && (
                <CaixinhasView
                  caixinhas={caixinhas}
                  accounts={accounts}
                  marketRates={marketRates}
                  onOpenNewCaixinha={() => {
                    setEditingCaixinha(null);
                    setIsCaixinhaModalOpen(true);
                  }}
                  onEditCaixinha={(c) => {
                    setEditingCaixinha(c);
                    setIsCaixinhaModalOpen(true);
                  }}
                  onDeleteCaixinha={handleDeleteCaixinha}
                  onQuickAction={handleCaixinhaQuickAction}
                />
              )}
              {planSubTab === 'comparators' && <ComparatorsView
                key={JSON.stringify([user.id, viewMode, space?.id, space?.status])}
                viewMode={viewMode} onFinanceChange={loadData}
                renderLegacy={id => <PlanningView key={id} archivedProjectId={id}
                  mode="projects" viewMode={viewMode} userId={user.id} accounts={accounts}
                  categories={categories} onFinanceChange={loadData} />}
              />}
              {planSubTab === 'projects' && <Suspense fallback={<p role="status" className="text-sm text-app-muted">Carregando projetos…</p>}>
              <ProjectsView
                key={JSON.stringify([user.id, viewMode, space?.id, space?.status])}
                viewMode={viewMode} userId={user.id} accounts={accounts} categories={categories}
                onFinanceChange={loadData}
                onAsk={(id, name) => {
                  setAssistantProject({ id, name, scope: assistantScope });
                  setIsAssistantOpen(true);
                }}
                renderLegacy={(id, onChange) => <PlanningView key={id} archivedProjectId={id}
                  mode="projects" viewMode={viewMode} userId={user.id} accounts={accounts}
                  categories={categories} onFinanceChange={onChange} />}
              /></Suspense>}
              {planSubTab === 'property' && (
                <PlanningView key={JSON.stringify([user.id, viewMode, space?.id, space?.status, planSubTab])}
                  mode={planSubTab} viewMode={viewMode} userId={user.id} accounts={accounts}
                  categories={categories} onFinanceChange={loadData} />
              )}
            </div>
          )}

          {currentTab === 'more' && (
            <MoreView
              accounts={accounts}
              categories={categories}
              onCreateAccount={handleCreateAccount}
              onDeleteAccount={handleDeleteAccount}
              onCreateCategory={handleCreateCategory}
              onDeleteCategory={handleDeleteCategory}
              onOpenCoupleModal={() => setIsCoupleModalOpen(true)}
              onOpenImportModal={openAssistantImportMode}
              onSeedDemoData={handleSeedDemoData}
            />
          )}
        </main>

        {/* Rodapé Desktop */}
        <footer className="border-t border-app-border bg-app-surface/60 py-4 text-center text-xs text-app-muted dark:text-slate-500 hidden lg:block mt-auto">
          <div className="max-w-6xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
            <div className="font-semibold">
              {APP_CONFIG.name}
            </div>
            <div className="num-tabular text-[11px] text-app-muted dark:text-slate-500">
              {marketRates
                ? `CDI B3: ${marketRates.cdiAnnual}% a.a. · Selic Meta: ${marketRates.selicMeta}% a.a.`
                : 'Taxas oficiais Banco Central & B3'}
            </div>
          </div>
        </footer>
      </div>

      {/* Modais Globais */}
      <TransactionModal
        isOpen={isTxModalOpen}
        onClose={() => {
          setIsTxModalOpen(false);
          setNewTxType('expense');
        }}
        initialType={newTxType}
        onSave={handleSaveTransaction}
        editingTx={editingTx}
        recentTransactions={transactions}
        categories={categories}
        accounts={accounts}
      />

      <CaixinhaModal
        isOpen={isCaixinhaModalOpen}
        onClose={() => setIsCaixinhaModalOpen(false)}
        onSave={handleSaveCaixinha}
        editingCaixinha={editingCaixinha}
      />

      <AssistantDrawer
        key={JSON.stringify([user.id, assistantScope, activeAssistantProject?.id])}
        isOpen={isAssistantOpen}
        project={activeAssistantProject ?? undefined}
        onClose={() => {
          setIsAssistantOpen(false);
          setAssistantProject(null);
        }}
        currentMonth={currentMonth}
        onTransactionCreated={loadData}
        onEditTransaction={(tx) => {
          setEditingTx(tx);
          setIsTxModalOpen(true);
        }}
        accounts={accounts}
        categories={categories}
        existingTransactions={transactions}
        initialImportMode={assistantImportHint}
        onConsumeImportMode={() => setAssistantImportHint(false)}
        onOpenManualTransaction={(draft) => {
          setEditingTx(
            draft
              ? ({
                  id: '',
                  description: draft.description || draft.rawText || '',
                  amountCents: draft.amountCents || 0,
                  type: draft.type || 'expense',
                  dueDate: draft.dueDate || getCurrentMonth() + '-01',
                  status: draft.status || 'pending',
                  categoryId: draft.categoryId || '',
                  accountId: draft.accountId || accounts[0]?.id || '',
                  visibility: draft.visibility ?? (viewMode === 'shared' ? 'shared' : 'personal'),
                  paidByUserId: user?.id || '',
                  splitType: 'equal',
                  splitUserPercent: 50,
                  createdAt: new Date().toISOString(),
                } as any)
              : null
          );
          setIsTxModalOpen(true);
        }}
      />

      <CoupleSpaceModal
        isOpen={isCoupleModalOpen}
        onClose={() => setIsCoupleModalOpen(false)}
      />
    </div>
  );
}

function PublicComparatorDemo() {
  const { theme, toggleTheme } = useTheme();
  return <main className="mx-auto grid max-w-6xl gap-5 p-4 sm:p-8">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-app-border pb-3 text-sm font-semibold">
      <a href="/" className="text-app-accent underline">Voltar para o login</a>
      <button type="button" className="min-h-11 rounded-xl border border-app-border px-3"
        onClick={toggleTheme}>Mudar para tema {theme === 'light' ? 'escuro' : 'claro'}</button>
    </header>
    <p className="text-sm text-app-muted">Demonstração com propostas fictícias. Você pode explorar os custos e as notas.</p>
    <ComparatorsView viewMode="me" demo />
  </main>;
}

export default function App() {
  const publicDemo = atComparators() && new URLSearchParams(window.location.search).get('demo') === '1';
  return (
    <ThemeProvider>
      {publicDemo ? <PublicComparatorDemo /> : <AuthProvider><MainApp /></AuthProvider>}
    </ThemeProvider>
  );
}
