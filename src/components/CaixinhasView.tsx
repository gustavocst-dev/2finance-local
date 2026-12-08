import { OverlayMotion } from './OverlayMotion';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  PiggyBank,
  Plus,
  Sparkles,
  TrendingUp,
  Landmark,
  ArrowRight,
  ShieldCheck,
  Edit2,
  Trash2,
  Calendar,
  AlertCircle,
  HelpCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Sliders,
  Info,
} from 'lucide-react';
import { Caixinha, FinancialAccount, MarketRates } from '../types/finance';
import { formatCentsToBRL } from '../utils/currency';
import { formatDateToBR } from '../utils/date';
import { CurrencyInput } from './CurrencyInput';

interface CaixinhasViewProps {
  caixinhas: Caixinha[];
  accounts: FinancialAccount[];
  marketRates: MarketRates | null;
  onOpenNewCaixinha: () => void;
  onEditCaixinha: (caixinha: Caixinha) => void;
  onDeleteCaixinha: (id: string) => void;
  onQuickAction: (caixinhaId: string, action: 'deposit' | 'withdraw', amountCents: number, accountId: string) => Promise<void>;
}

export const CaixinhasView: React.FC<CaixinhasViewProps> = ({
  caixinhas,
  accounts,
  marketRates,
  onOpenNewCaixinha,
  onEditCaixinha,
  onDeleteCaixinha,
  onQuickAction,
}) => {
  // Estado para modal rápido de aporte/resgate
  const [actionModal, setActionModal] = useState<{
    isOpen: boolean;
    caixinha: Caixinha | null;
    type: 'deposit' | 'withdraw';
  }>({ isOpen: false, caixinha: null, type: 'deposit' });
  const [actionAmountCents, setActionAmountCents] = useState<number>(0);
  const [selectedAccountId, setSelectedAccountId] = useState<string>(accounts[0]?.id || '');

  // Sub-aba: "minhas-caixinhas" ou "simulador"
  const [activeSubTab, setActiveSubTab] = useState<'list' | 'simulator'>('list');

  // Estado do Simulador de Projeções (SEM LIMITE DE 12 MESES)
  const [simSelectedCaixinhaId, setSimSelectedCaixinhaId] = useState<string>('all');
  const [simExtraAporteCents, setSimExtraAporteCents] = useState<number>(0);
  const [simMonthlyAporteCents, setSimMonthlyAporteCents] = useState<number>(50000); // R$ 500/mês
  const [simMonths, setSimMonths] = useState<number>(24); // 24 meses padrão
  const [customMonthsInput, setCustomMonthsInput] = useState<string>('24');
  const [manualCdiRate, setManualCdiRate] = useState<number | null>(null);

  // Total acumulado em caixinhas
  const totalSavedCents = caixinhas.reduce((s, c) => s + c.currentBalanceCents, 0);

  // Taxas oficiais do SGS ou taxa manual
  const officialCdi = marketRates?.cdiAnnual || 13.65;
  const officialSelic = marketRates?.selicMeta || 13.75;
  const cdiAnnual = manualCdiRate !== null ? manualCdiRate : officialCdi;

  // Caixinha selecionada para a simulação
  const selectedCaixinha = caixinhas.find((c) => c.id === simSelectedCaixinhaId);
  const simInitialCents = selectedCaixinha
    ? selectedCaixinha.currentBalanceCents
    : totalSavedCents;

  const simCdiPct = selectedCaixinha ? selectedCaixinha.cdiPercentage : 100;
  const effectiveAnnualRate = (cdiAnnual / 100) * (simCdiPct / 100);

  // Capitalização oficial B3: 252 dias úteis no ano, média de 21 dias úteis por mês
  // Taxa diária: (1 + i_ano)^(1/252) - 1
  const dailyRate = Math.pow(1 + effectiveAnnualRate, 1 / 252) - 1;
  const monthlyRate = Math.pow(1 + dailyRate, 21) - 1;

  // Cálculos Mês a Mês
  const today = new Date();
  const currentMonthIdx = today.getMonth();
  const currentYear = today.getFullYear();

  let accumulatedBalanceWithAportes = simInitialCents + simExtraAporteCents;
  let accumulatedInvestedWithAportes = simInitialCents + simExtraAporteCents;

  let balanceWithoutAportes = simInitialCents;
  const investedWithoutAportes = simInitialCents;

  const projections: {
    monthIndex: number;
    monthLabel: string;
    investedCents: number;
    grossBalanceCents: number;
    grossProfitCents: number;
    netBalanceCents: number;
    netProfitCents: number;
    taxRatePct: number;
  }[] = [];

  for (let m = 1; m <= simMonths; m++) {
    // Rendimento sobre o saldo existente
    const yieldMonth = accumulatedBalanceWithAportes * monthlyRate;
    accumulatedBalanceWithAportes += yieldMonth + simMonthlyAporteCents;
    accumulatedInvestedWithAportes += simMonthlyAporteCents;

    // Cenário sem novos aportes
    balanceWithoutAportes += balanceWithoutAportes * monthlyRate;

    // Tabela regressiva de IR (baseada em dias corridos aproximados: 30 dias/mês)
    const elapsedDays = m * 30;
    let taxRatePct = 0.225;
    if (elapsedDays > 720) {
      taxRatePct = 0.15;
    } else if (elapsedDays > 360) {
      taxRatePct = 0.175;
    } else if (elapsedDays > 180) {
      taxRatePct = 0.20;
    }

    const grossProfitCents = Math.round(accumulatedBalanceWithAportes - accumulatedInvestedWithAportes);
    const netProfitCents = Math.round(grossProfitCents * (1 - taxRatePct));
    const netBalanceCents = Math.round(accumulatedInvestedWithAportes + netProfitCents);

    const targetDate = new Date(currentYear, currentMonthIdx + m, 1);
    const monthName = targetDate.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' });

    projections.push({
      monthIndex: m,
      monthLabel: monthName,
      investedCents: accumulatedInvestedWithAportes,
      grossBalanceCents: Math.round(accumulatedBalanceWithAportes),
      grossProfitCents,
      netBalanceCents,
      netProfitCents,
      taxRatePct: taxRatePct * 100,
    });
  }

  const finalProjection = projections[projections.length - 1] || {
    investedCents: simInitialCents,
    grossBalanceCents: simInitialCents,
    grossProfitCents: 0,
    netBalanceCents: simInitialCents,
    netProfitCents: 0,
    taxRatePct: 22.5,
  };

  // Rendimento sem aportes
  const withoutGrossProfit = Math.round(balanceWithoutAportes - investedWithoutAportes);
  const withoutTaxRate = simMonths * 30 > 720 ? 0.15 : simMonths * 30 > 360 ? 0.175 : simMonths * 30 > 180 ? 0.20 : 0.225;
  const withoutNetProfit = Math.round(withoutGrossProfit * (1 - withoutTaxRate));
  const withoutNetBalance = Math.round(investedWithoutAportes + withoutNetProfit);

  // Abertura do modal de ação
  const openAction = (caixinha: Caixinha, type: 'deposit' | 'withdraw') => {
    setActionModal({ isOpen: true, caixinha, type });
    setActionAmountCents(0);
    setSelectedAccountId(accounts[0]?.id || '');
  };

  const handleConfirmAction = async () => {
    if (!actionModal.caixinha || actionAmountCents <= 0 || !selectedAccountId) return;
    await onQuickAction(actionModal.caixinha.id, actionModal.type, actionAmountCents, selectedAccountId);
    setActionModal({ isOpen: false, caixinha: null, type: 'deposit' });
  };

  return (
    <div className="space-y-6">
      {/* Top Banner & Seletor de Sub-Abas */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold text-app-text dark:text-white tracking-tight flex items-center gap-2">
            <PiggyBank className="w-5 h-5 text-app-accent" />
            <span>Caixinhas & Reservas</span>
          </h2>
          <p className="text-xs sm:text-sm text-app-muted mt-0.5">
            Gestão de reservas de emergência, metas financeiras e simulador de rentabilidade B3
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Sub-Aba Toggle */}
          <div className="flex items-center p-1 bg-app-surface rounded-xl border border-app-border shadow-sm text-xs font-bold">
            <button
              onClick={() => setActiveSubTab('list')}
              className={`px-3 py-1.5 rounded-lg transition-all ${
                activeSubTab === 'list'
                  ? 'bg-brand-petrol text-white shadow-sm'
                  : 'text-app-muted hover:text-app-text'
              }`}
            >
              Minhas Caixinhas
            </button>
            <button
              onClick={() => setActiveSubTab('simulator')}
              className={`px-3 py-1.5 rounded-lg transition-all ${
                activeSubTab === 'simulator'
                  ? 'bg-brand-petrol text-white shadow-sm'
                  : 'text-app-muted hover:text-app-text'
              }`}
            >
              Simulador Estendido
            </button>
          </div>

          <button
            onClick={onOpenNewCaixinha}
            className="h-10 px-3.5 flex items-center gap-2 bg-brand-petrol hover:bg-brand-petrol-hover active:scale-95 text-white text-xs font-bold rounded-xl shadow-md shadow-brand-petrol/25 transition-all shrink-0"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span className="hidden sm:inline">Nova Caixinha</span>
          </button>
        </div>
      </div>

      {/* ==================== SUB-ABA 1: LISTA DE CAIXINHAS ==================== */}
      {activeSubTab === 'list' && (
        <div className="space-y-5">
          {/* Cartões Informativos Rápidos */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="motion-card bg-app-surface border border-app-border rounded-2xl p-4 sm:p-5 shadow-sm">
              <div className="text-xs font-medium text-app-muted mb-1">
                Total Guardado em Caixinhas
              </div>
              <div className="text-xl sm:text-2xl font-extrabold num-tabular text-app-text dark:text-white">
                {formatCentsToBRL(totalSavedCents)}
              </div>
              <div className="text-[11px] text-app-muted mt-1">
                Patrimônio separado em reservas
              </div>
            </div>

            <div className="motion-card bg-app-surface border border-app-border rounded-2xl p-4 sm:p-5 shadow-sm">
              <div className="text-xs font-medium text-app-muted mb-1">
                Taxa CDI B3 Oficial
              </div>
              <div className="text-xl sm:text-2xl font-extrabold num-tabular text-app-accent">
                {officialCdi}% a.a.
              </div>
              <div className="text-[11px] text-app-muted mt-1">
                SGS Série 4389 (Banco Central)
              </div>
            </div>

            <div className="motion-card bg-app-surface border border-app-border rounded-2xl p-4 sm:p-5 shadow-sm">
              <div className="text-xs font-medium text-app-muted mb-1">
                Taxa Selic Meta
              </div>
              <div className="text-xl sm:text-2xl font-extrabold num-tabular text-app-positive">
                {officialSelic}% a.a.
              </div>
              <div className="text-[11px] text-app-muted mt-1">
                Fixada pelo Copom
              </div>
            </div>
          </div>

          {/* Grid de Caixinhas */}
          {caixinhas.length === 0 ? (
            <div className="motion-card bg-app-surface border border-app-border rounded-2xl p-12 text-center text-app-muted text-xs space-y-3">
              <PiggyBank className="w-10 h-10 text-app-accent mx-auto opacity-60" />
              <p>Você ainda não possui caixinhas ou reservas cadastradas.</p>
              <button
                onClick={onOpenNewCaixinha}
                className="px-4 py-2 text-xs font-bold text-white bg-brand-petrol hover:bg-brand-petrol-hover rounded-xl transition-all shadow-sm"
              >
                Criar primeira caixinha
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {caixinhas.map((c) => {
                const targetCents = c.targetAmountCents || 0;
                const hasTarget = targetCents > 0;
                const progressPct = hasTarget ? Math.min(Math.round((c.currentBalanceCents / targetCents) * 100), 100) : 0;

                return (
                  <div
                    key={c.id}
                    className="motion-card bg-app-surface border border-app-border rounded-2xl p-5 shadow-sm space-y-4 hover:border-app-accent/40 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-app-accent/10 text-app-accent flex items-center justify-center font-bold shrink-0">
                          <PiggyBank className="w-5 h-5" />
                        </div>
                        <div>
                          <h3 className="font-bold text-base text-app-text dark:text-white">
                            {c.name}
                          </h3>
                          <div className="text-[11px] text-app-muted mt-0.5">
                            {c.institution} · {c.yieldRule === 'cdi' ? `${c.cdiPercentage}% do CDI` : 'Taxa Pré-fixada'}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => onEditCaixinha(c)}
                          className="p-1.5 rounded-lg text-app-muted hover:text-app-accent hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          title="Editar caixinha"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => onDeleteCaixinha(c.id)}
                          className="p-1.5 rounded-lg text-app-muted hover:text-app-negative hover:bg-rose-50 dark:hover:bg-rose-950/20 transition-colors"
                          title="Excluir caixinha"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Saldo da Caixinha */}
                    <div className="p-3.5 rounded-xl bg-app-canvas flex items-center justify-between">
                      <div>
                        <div className="text-[11px] font-medium text-app-muted">
                          Saldo Atual
                        </div>
                        <div className="text-xl font-extrabold num-tabular text-app-text dark:text-white mt-0.5">
                          {formatCentsToBRL(c.currentBalanceCents)}
                        </div>
                      </div>
                      {hasTarget && (
                        <div className="text-right">
                          <div className="text-[11px] font-medium text-app-muted">
                            Meta: {formatCentsToBRL(targetCents)}
                          </div>
                          <div className="text-xs font-bold text-app-accent mt-0.5">
                            {progressPct}% concluído
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Barra de Progresso da Meta */}
                    {hasTarget && (
                      <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-brand-petrol transition-all duration-300"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    )}

                    {/* Ações Rápidas: Aporte / Resgate */}
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        onClick={() => openAction(c, 'deposit')}
                        className="h-9 px-3 flex items-center justify-center gap-1.5 rounded-xl bg-[#10B981]/10 hover:bg-[#10B981]/20 text-app-positive text-xs font-bold transition-colors"
                      >
                        <ArrowDownLeft className="w-3.5 h-3.5" />
                        <span>Aportar</span>
                      </button>

                      <button
                        onClick={() => openAction(c, 'withdraw')}
                        className="h-9 px-3 flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-app-text dark:text-slate-200 text-xs font-bold transition-colors"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                        <span>Resgatar</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================== SUB-ABA 2: SIMULADOR ESTENDIDO ==================== */}
      {activeSubTab === 'simulator' && (
        <div className="space-y-6">
          {/* Painel de Parâmetros de Simulação */}
          <div className="motion-card bg-app-surface border border-app-border rounded-2xl p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-app-border pb-3">
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-app-accent" />
                <h3 className="font-bold text-sm text-app-text dark:text-white">
                  Parâmetros de Simulação B3
                </h3>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-app-muted">CDI Utilizado:</span>
                <span className="font-extrabold num-tabular text-app-accent">
                  {cdiAnnual}% a.a.
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {/* Saldo Inicial */}
              <div>
                <label className="block text-xs font-semibold text-app-text dark:text-slate-300 mb-1">
                  Base Inicial
                </label>
                <select
                  value={simSelectedCaixinhaId}
                  onChange={(e) => setSimSelectedCaixinhaId(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-app-canvas border border-app-border text-xs font-bold text-app-text dark:text-white focus:outline-none focus:border-app-accent"
                >
                  <option value="all">Todas as Caixinhas ({formatCentsToBRL(totalSavedCents)})</option>
                  {caixinhas.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({formatCentsToBRL(c.currentBalanceCents)})
                    </option>
                  ))}
                </select>
              </div>

              {/* Aporte Extra Único */}
              <div>
                <label className="block text-xs font-semibold text-app-text dark:text-slate-300 mb-1">
                  Aporte Extra Inicial
                </label>
                <CurrencyInput
                  valueCents={simExtraAporteCents}
                  onChangeCents={setSimExtraAporteCents}
                  className="w-full h-10 px-3 rounded-xl bg-app-canvas border border-app-border text-xs font-bold text-app-text dark:text-white focus:outline-none focus:border-app-accent"
                  placeholder="R$ 0,00"
                />
              </div>

              {/* Aporte Mensal Recorrente */}
              <div>
                <label className="block text-xs font-semibold text-app-text dark:text-slate-300 mb-1">
                  Aporte Mensal Recorrente
                </label>
                <CurrencyInput
                  valueCents={simMonthlyAporteCents}
                  onChangeCents={setSimMonthlyAporteCents}
                  className="w-full h-10 px-3 rounded-xl bg-app-canvas border border-app-border text-xs font-bold text-app-text dark:text-white focus:outline-none focus:border-app-accent"
                  placeholder="R$ 500,00"
                />
              </div>
            </div>

            {/* Prazos em Meses ou Anos (SEM O LIMITE DE 12 MESES) */}
            <div className="space-y-2 pt-2">
              <label className="block text-xs font-semibold text-app-text dark:text-slate-300">
                Prazo da Simulação (a partir de hoje: {formatDateToBR(today.toISOString().split('T')[0])})
              </label>

              <div className="flex flex-wrap items-center gap-2">
                {[
                  { label: '6 meses', months: 6 },
                  { label: '1 ano', months: 12 },
                  { label: '2 anos', months: 24 },
                  { label: '5 anos', months: 60 },
                  { label: '10 anos', months: 120 },
                ].map((item) => (
                  <button
                    key={item.months}
                    onClick={() => {
                      setSimMonths(item.months);
                      setCustomMonthsInput(String(item.months));
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                      simMonths === item.months
                        ? 'bg-brand-petrol text-white shadow-sm'
                        : 'bg-app-canvas text-app-muted hover:text-app-text border border-app-border'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}

                {/* Input personalizado de meses */}
                <div className="flex items-center gap-1.5 ml-auto">
                  <span className="text-[11px] text-app-muted">Personalizado:</span>
                  <input
                    type="number"
                    min="1"
                    max="360"
                    value={customMonthsInput}
                    onChange={(e) => {
                      setCustomMonthsInput(e.target.value);
                      const num = parseInt(e.target.value, 10);
                      if (!isNaN(num) && num > 0) setSimMonths(num);
                    }}
                    className="w-16 h-8 px-2 rounded-lg bg-app-canvas border border-app-border text-xs font-bold text-center text-app-text dark:text-white focus:outline-none focus:border-app-accent"
                  />
                  <span className="text-[11px] text-app-muted">meses</span>
                </div>
              </div>
            </div>
          </div>

          {/* Cards de Comparativo: Com Aportes vs Sem Novos Aportes */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Cenário A: Com Novos Aportes */}
            <div className="motion-card bg-gradient-to-br from-brand-ink to-brand-petrol text-white rounded-2xl p-5 shadow-lg space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-100">
                  Cenário com Novos Aportes ({simMonths} meses)
                </span>
                <span className="text-xs font-extrabold text-emerald-100 bg-[#10B981]/20 px-2 py-0.5 rounded-md">
                  Recomendado
                </span>
              </div>

              <div>
                <div className="text-xs text-slate-300">Saldo Líquido Estimado</div>
                <div className="text-3xl font-extrabold num-tabular tracking-tight mt-0.5">
                  {formatCentsToBRL(finalProjection.netBalanceCents)}
                </div>
                <div className="text-xs text-slate-300 mt-1">
                  Bruto: {formatCentsToBRL(finalProjection.grossBalanceCents)} (IR: {finalProjection.taxRatePct}%)
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-3 border-t border-white/10 text-xs">
                <div>
                  <div className="text-slate-300">Total Investido do Bolso</div>
                  <div className="font-bold num-tabular text-sm mt-0.5">
                    {formatCentsToBRL(finalProjection.investedCents)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-300">Rendimento Líquido</div>
                  <div className="font-bold num-tabular text-sm text-app-positive mt-0.5">
                    +{formatCentsToBRL(finalProjection.netProfitCents)}
                  </div>
                </div>
              </div>
            </div>

            {/* Cenário B: Sem Novos Aportes */}
            <div className="motion-card bg-app-surface border border-app-border rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-app-muted">
                  Sem Novos Aportes (Apenas Saldo Inicial)
                </span>
                <span className="text-xs text-app-muted">Passivo</span>
              </div>

              <div>
                <div className="text-xs text-app-muted">Saldo Líquido Estimado</div>
                <div className="text-3xl font-extrabold num-tabular text-app-text dark:text-white tracking-tight mt-0.5">
                  {formatCentsToBRL(withoutNetBalance)}
                </div>
                <div className="text-xs text-app-muted mt-1">
                  Bruto: {formatCentsToBRL(balanceWithoutAportes)}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-3 border-t border-app-border text-xs">
                <div>
                  <div className="text-app-muted">Total Inicial</div>
                  <div className="font-bold num-tabular text-sm text-app-text dark:text-white mt-0.5">
                    {formatCentsToBRL(investedWithoutAportes)}
                  </div>
                </div>
                <div>
                  <div className="text-app-muted">Rendimento Líquido</div>
                  <div className="font-bold num-tabular text-sm text-app-positive mt-0.5">
                    +{formatCentsToBRL(withoutNetProfit)}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Tabela de Evolução Temporal */}
          <div className="motion-card bg-app-surface border border-app-border rounded-2xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-app-border flex items-center justify-between">
              <div>
                <h4 className="font-bold text-xs uppercase tracking-wider text-app-text dark:text-white">
                  {simMonths > 24 ? 'Resumo Anual da Simulação' : 'Evolução Mês a Mês da Simulação'}
                </h4>
                <p className="text-[11px] text-app-muted mt-0.5">
                  Calculado com 252 dias úteis anuais (convenção B3) e tabela regressiva de IR
                </p>
              </div>
            </div>

            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-app-canvas border-b border-app-border text-app-muted font-bold text-[10px] uppercase">
                  <tr>
                    <th className="py-2.5 px-3.5">Período</th>
                    <th className="py-2.5 px-3.5 text-right">Total Investido</th>
                    <th className="py-2.5 px-3.5 text-right">Saldo Bruto</th>
                    <th className="py-2.5 px-3.5 text-right">Alíquota IR</th>
                    <th className="py-2.5 px-3.5 text-right">Rend. Líquido</th>
                    <th className="py-2.5 px-3.5 text-right font-extrabold text-app-accent">Saldo Líquido</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-app-border">
                  {projections
                    .filter((_, idx) => (simMonths > 24 ? (idx + 1) % 12 === 0 || idx === projections.length - 1 : true))
                    .map((item) => (
                      <tr key={item.monthIndex} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-3.5 font-bold text-app-text dark:text-white">
                          Mês {item.monthIndex} ({item.monthLabel})
                        </td>
                        <td className="py-2.5 px-3.5 text-right num-tabular text-app-muted">
                          {formatCentsToBRL(item.investedCents)}
                        </td>
                        <td className="py-2.5 px-3.5 text-right num-tabular font-medium text-app-text dark:text-slate-200">
                          {formatCentsToBRL(item.grossBalanceCents)}
                        </td>
                        <td className="py-2.5 px-3.5 text-right num-tabular font-semibold text-app-warning">
                          {item.taxRatePct}%
                        </td>
                        <td className="py-2.5 px-3.5 text-right num-tabular font-bold text-app-positive">
                          +{formatCentsToBRL(item.netProfitCents)}
                        </td>
                        <td className="py-2.5 px-3.5 text-right num-tabular font-extrabold text-app-accent">
                          {formatCentsToBRL(item.netBalanceCents)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Aviso Legal de Premissas */}
          <div className="p-4 rounded-2xl bg-app-canvas border border-app-border flex items-start gap-3 text-xs text-app-muted">
            <Info className="w-4 h-4 text-app-accent shrink-0 mt-0.5" />
            <div className="space-y-1">
              <span className="font-bold text-app-text dark:text-slate-200">
                Aviso de Premissas e Caráter Hipotético:
              </span>
              <p>
                Esta é uma simulação matemática projetada com base na taxa CDI atual ({cdiAnnual}% a.a.) e capitalização composta em dias úteis (252 d.u./ano).
                As taxas futuras de juros podem oscilar conforme as decisões do Copom. As simulações nunca alteram seus saldos reais nem criam movimentações bancárias.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Modal Rápido de Aporte / Resgate */}
      <OverlayMotion>{actionModal.isOpen && actionModal.caixinha && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="motion-panel w-full max-w-md bg-app-surface rounded-3xl border border-app-border shadow-2xl p-6 space-y-5">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-app-accent">
                {actionModal.type === 'deposit' ? 'Guardar Dinheiro' : 'Resgatar Dinheiro'}
              </span>
              <h3 className="text-lg font-extrabold text-app-text dark:text-white mt-0.5">
                {actionModal.caixinha.name}
              </h3>
              <p className="text-xs text-app-muted">
                Saldo atual: {formatCentsToBRL(actionModal.caixinha.currentBalanceCents)}
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-app-text dark:text-slate-300 mb-1">
                  Valor do {actionModal.type === 'deposit' ? 'Aporte' : 'Resgate'}
                </label>
                <CurrencyInput
                  valueCents={actionAmountCents}
                  onChangeCents={setActionAmountCents}
                  className="w-full h-11 px-3.5 rounded-xl border border-app-border bg-app-canvas text-sm font-bold text-app-text dark:text-white focus:outline-none focus:border-app-accent"
                  autoFocus={true}
                  placeholder="R$ 0,00"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-app-text dark:text-slate-300 mb-1">
                  {actionModal.type === 'deposit' ? 'Origem do Dinheiro (Conta)' : 'Destino do Resgate (Conta)'}
                </label>
                <select
                  value={selectedAccountId}
                  onChange={(e) => setSelectedAccountId(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-app-border bg-app-canvas text-xs font-semibold text-app-text dark:text-white focus:outline-none focus:border-app-accent"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({formatCentsToBRL(a.currentBalanceCents)})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                onClick={handleConfirmAction}
                disabled={actionAmountCents <= 0}
                className="flex-1 h-11 rounded-xl bg-brand-petrol hover:bg-brand-petrol-hover active:scale-95 text-white text-xs font-bold transition-all shadow-md shadow-brand-petrol/25 disabled:opacity-50"
              >
                Confirmar {actionModal.type === 'deposit' ? 'Aporte' : 'Resgate'}
              </button>

              <button
                onClick={() => setActionModal({ isOpen: false, caixinha: null, type: 'deposit' })}
                className="h-11 px-4 rounded-xl border border-app-border hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-app-muted transition-colors"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}</OverlayMotion>
    </div>
  );
};
