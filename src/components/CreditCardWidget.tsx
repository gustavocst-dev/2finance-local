/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { CreditCard, Calendar, ChevronRight, Layers, Wifi, ShieldCheck } from 'lucide-react';
import { Transaction, FinancialAccount } from '../types/finance';
import { formatCentsToBRL } from '../utils/currency';
import { formatMonthName } from '../utils/date';
import { useAuth } from '../context/AuthContext';

interface CreditCardWidgetProps {
  transactions: Transaction[];
  accounts: FinancialAccount[];
  currentMonth: string;
  onNavigateToTransactions?: (filterType?: 'all' | 'pending' | 'overdue' | 'paid', categoryId?: string) => void;
  hideBalances?: boolean;
}

export const CreditCardWidget: React.FC<CreditCardWidgetProps> = ({
  transactions,
  accounts,
  currentMonth,
  onNavigateToTransactions,
  hideBalances = false,
}) => {
  const { user } = useAuth();

  // Encontra conta de cartão ou padrão
  const cardAccount = accounts.find(
    (a) =>
      a.name.toLowerCase().includes('cart') ||
      a.name.toLowerCase().includes('crédito') ||
      a.name.toLowerCase().includes('credito') ||
      a.name.toLowerCase().includes('nubank')
  ) || accounts[0];

  // Gera lista dos próximos 4 meses a partir do mês atual
  const timelineMonths = useMemo(() => {
    const list: string[] = [];
    const [currY, currM] = currentMonth.split('-').map(Number);
    for (let i = 0; i < 4; i++) {
      const targetMonthIndex = (currM - 1) + i;
      const year = currY + Math.floor(targetMonthIndex / 12);
      const month = (targetMonthIndex % 12) + 1;
      list.push(`${year}-${String(month).padStart(2, '0')}`);
    }
    return list;
  }, [currentMonth]);

  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonth);

  // Calcula valores de fatura por mês
  const invoicesByMonth = useMemo(() => {
    const map = new Map<string, { totalCents: number; items: Transaction[] }>();

    timelineMonths.forEach((m) => {
      map.set(m, { totalCents: 0, items: [] });
    });

    transactions.forEach((tx) => {
      if (tx.type !== 'expense') return;

      const txMonth = tx.dueDate.substring(0, 7);
      if (map.has(txMonth)) {
        const entry = map.get(txMonth)!;
        entry.totalCents += tx.amountCents;
        entry.items.push(tx);
      }
    });

    return map;
  }, [transactions, timelineMonths]);

  const activeInvoice = invoicesByMonth.get(selectedMonth) || { totalCents: 0, items: [] };
  const currentInvoiceTotal = invoicesByMonth.get(currentMonth)?.totalCents || 0;

  const displayMoney = (cents: number) => {
    if (hideBalances) return '••••••';
    return formatCentsToBRL(cents);
  };

  const holderName = user?.name ? user.name.toUpperCase() : 'TITULAR DO CARTÃO';

  return (
    <div className="motion-card bg-app-surface border border-app-border rounded-3xl p-5 sm:p-6 shadow-sm space-y-5">
      {/* Cabeçalho do Widget */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-app-highlight text-app-accent flex items-center justify-center">
            <CreditCard className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-app-text dark:text-white">
              Cartões de Crédito
            </h2>
            <p className="text-[11px] text-app-muted">
              Fatura consolidada e parcelamentos futuros
            </p>
          </div>
        </div>

        <div className="text-right">
          <div className="text-[10px] text-app-muted font-semibold uppercase tracking-wider">
            Fatura {formatMonthName(currentMonth).split(' ')[0]}
          </div>
          <div className="text-base font-extrabold text-app-text dark:text-white num-tabular">
            {displayMoney(currentInvoiceTotal)}
          </div>
        </div>
      </div>

      {/* Mockup Visual do Cartão de Crédito Físico (Black Card) */}
      <div className="motion-card relative overflow-hidden rounded-2xl p-5 sm:p-6 bg-gradient-to-tr from-[#090D16] via-[#131B2E] to-[#0A0E17] text-white shadow-xl border border-slate-800/90 select-none group">
        {/* Detalhe metálico escovado e textura */}
        <div
          className="absolute inset-0 opacity-20 pointer-events-none mix-blend-overlay"
          style={{
            backgroundImage: 'radial-gradient(ellipse at 80% 20%, rgba(53, 99, 255, 0.4), transparent 60%)',
          }}
        />

        <div className="relative z-10 flex flex-col justify-between h-44 sm:h-48">
          {/* Topo do Cartão: Banco + Contactless */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="font-extrabold tracking-wider text-xs sm:text-sm text-slate-100 uppercase">
                {cardAccount?.name || '2finance Black'}
              </span>
              <span className="text-[9px] font-bold px-2 py-0.5 rounded bg-white/10 text-slate-300 border border-white/15">
                ULTRAVIOLETA
              </span>
            </div>
            <Wifi className="w-5 h-5 text-slate-400 rotate-90" />
          </div>

          {/* Centro: Chip EMV Metálico Dourado */}
          <div className="flex items-center gap-3">
            <div className="w-11 h-8 rounded-md bg-gradient-to-br from-amber-200 via-amber-400 to-amber-600 p-0.5 shadow-md flex items-center justify-center">
              <div className="w-full h-full rounded border border-amber-800/30 flex items-center justify-around opacity-75">
                <div className="w-2 h-4 border-r border-amber-800/40" />
                <div className="w-2 h-4 border-l border-amber-800/40" />
              </div>
            </div>
            <span className="text-[10px] text-slate-400 font-mono tracking-widest">
              NFC READY
            </span>
          </div>

          {/* Base: Número Mascarado, Titular, Validade e Bandeira */}
          <div className="space-y-1">
            <div className="font-mono text-sm sm:text-base tracking-[0.25em] text-slate-200 num-tabular">
              •••• •••• •••• 8829
            </div>

            <div className="flex items-end justify-between pt-1">
              <div>
                <div className="text-[9px] text-slate-400 font-mono uppercase tracking-wider">
                  Membro desde
                </div>
                <div className="text-xs font-bold tracking-wider text-slate-100 truncate max-w-[170px] sm:max-w-[220px]">
                  {holderName}
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="text-right">
                  <div className="text-[9px] text-slate-400 font-mono">VALIDADE</div>
                  <div className="text-xs font-mono font-bold text-slate-200">11/29</div>
                </div>

                {/* Bandeira Mastercard Geométrica */}
                <div className="flex items-center -space-x-2.5 opacity-90">
                  <div className="w-6 h-6 rounded-full bg-[#EB001B]" />
                  <div className="w-6 h-6 rounded-full bg-[#F79E1B]/90 mix-blend-screen" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Linha do Tempo / Seletor de Faturas Futuras */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-bold text-app-text dark:text-white flex items-center gap-1.5 text-[11px] uppercase tracking-wider">
            <Calendar className="w-3.5 h-3.5 text-app-accent" />
            Evolução de Faturas Futuras
          </span>
          <span className="text-[11px] text-app-muted">
            {activeInvoice.items.length} lançamento{activeInvoice.items.length === 1 ? '' : 's'}
          </span>
        </div>

        {/* Abas Horizontais dos Meses */}
        <div className="grid grid-cols-4 gap-1.5 p-1 bg-app-canvas rounded-2xl border border-app-border">
          {timelineMonths.map((m) => {
            const isSelected = selectedMonth === m;
            const invoice = invoicesByMonth.get(m);
            const [y, monthNum] = m.split('-');
            const shortName = formatMonthName(m).split(' ')[0].substring(0, 3);

            return (
              <button
                key={m}
                onClick={() => setSelectedMonth(m)}
                className={`py-2 px-1 rounded-xl text-center transition-all ${
                  isSelected
                    ? 'bg-app-surface text-app-accent shadow-sm font-bold border border-app-accent/20'
                    : 'text-app-muted hover:text-app-text dark:hover:text-white'
                }`}
              >
                <div className="text-[11px] uppercase font-bold tracking-tight">
                  {shortName} '{y.substring(2)}
                </div>
                <div className="text-[11px] num-tabular mt-0.5 font-extrabold truncate">
                  {displayMoney(invoice?.totalCents || 0)}
                </div>
              </button>
            );
          })}
        </div>

        {/* Detalhe da fatura selecionada */}
        <div className="rounded-2xl bg-app-canvas p-3 border border-app-border">
          <div className="flex items-center justify-between text-xs pb-2 border-b border-app-border">
            <span className="font-semibold text-app-text dark:text-slate-200">
              Fatura de {formatMonthName(selectedMonth)}
            </span>
            <span className="font-extrabold text-app-accent num-tabular">
              {displayMoney(activeInvoice.totalCents)}
            </span>
          </div>

          {activeInvoice.items.length === 0 ? (
            <div className="py-4 text-center text-app-muted text-xs">
              Nenhuma parcela programada para este mês.
            </div>
          ) : (
            <div className="divide-y divide-[#E4E9F2]/60 dark:divide-[#1E293B] max-h-36 overflow-y-auto pt-1 pr-1">
              {activeInvoice.items.map((tx) => (
                <div key={tx.id} className="py-2 flex items-center justify-between text-xs gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-app-text dark:text-white truncate">
                      {tx.description}
                    </div>
                    <div className="text-[10px] text-app-muted flex items-center gap-1.5">
                      <span>{tx.categoryName || 'Geral'}</span>
                      <span>·</span>
                      <span>Vencimento {tx.dueDate.split('-')[2]}/{tx.dueDate.split('-')[1]}</span>
                    </div>
                  </div>
                  <div className="font-bold num-tabular text-app-text dark:text-white shrink-0">
                    {displayMoney(tx.amountCents)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
