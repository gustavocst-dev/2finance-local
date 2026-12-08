/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { HeartHandshake, Users, ArrowRightLeft, ShieldCheck, User } from 'lucide-react';
import { CoupleBalanceSummary, Transaction } from '../types/finance';
import { formatCentsToBRL } from '../utils/currency';
import { useAuth } from '../context/AuthContext';

interface CoupleSplitWidgetProps {
  coupleBalance: CoupleBalanceSummary | null;
  transactions: Transaction[];
  onNavigateToTransactions?: (filterType?: 'all' | 'pending' | 'overdue' | 'paid') => void;
  onOpenCoupleModal?: () => void;
  hideBalances?: boolean;
}

export const CoupleSplitWidget: React.FC<CoupleSplitWidgetProps> = ({
  coupleBalance,
  transactions,
  onNavigateToTransactions,
  onOpenCoupleModal,
  hideBalances = false,
}) => {
  const { user, space } = useAuth();

  const displayMoney = (cents: number) => {
    if (hideBalances) return '••••••';
    return formatCentsToBRL(cents);
  };

  const sharedTransactions = transactions
    .filter((t) => t.visibility === 'shared' && t.type === 'expense')
    .slice(0, 5);

  const totalShared = coupleBalance?.totalSharedExpenseCents || 0;
  const user1Paid = coupleBalance?.user1PaidCents || 0;
  const user2Paid = coupleBalance?.user2PaidCents || 0;

  const user1Name = user?.name ? user.name.split(' ')[0] : 'Você';
  const partnerName = space?.partnerName || 'Parceiro(a)';

  // Proporção de divisão (ex: 33% de uma pessoa e 67% da outra)
  let user1Pct = 50;
  let user2Pct = 50;
  if (totalShared > 0) {
    user1Pct = Math.round((user1Paid / totalShared) * 100);
    user2Pct = 100 - user1Pct;
  }

  return (
    <div className="motion-card bg-app-surface border border-app-border rounded-3xl p-5 sm:p-6 shadow-sm space-y-5">
      {/* Topo do Widget */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-pink-500/10 text-pink-500 flex items-center justify-center">
            <HeartHandshake className="w-4 h-4 stroke-[2.5]" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-app-text dark:text-white">
              Divisão da Casa / Nosso Espaço
            </h2>
            <p className="text-[11px] text-app-muted">
              Contas conjuntas e proporção do casal
            </p>
          </div>
        </div>

        <div className="text-right">
          <div className="text-[10px] text-app-muted font-semibold uppercase tracking-wider">
            Total Compartilhado
          </div>
          <div className="text-base font-extrabold text-app-text dark:text-white num-tabular">
            {displayMoney(totalShared)}
          </div>
        </div>
      </div>

      {/* Barra de Progresso Bicolor Indicando a Proporção */}
      <div className="p-4 rounded-2xl bg-app-canvas border border-app-border space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <div className="flex items-center gap-1.5 font-bold text-app-accent">
            <span className="w-2.5 h-2.5 rounded-full bg-brand-petrol" />
            <span>{user1Name}: {user1Pct}%</span>
            <span className="text-[11px] text-slate-400 font-normal num-tabular">
              ({displayMoney(user1Paid)})
            </span>
          </div>

          <div className="flex items-center gap-1.5 font-bold text-[#EC4899]">
            <span className="text-[11px] text-slate-400 font-normal num-tabular">
              ({displayMoney(user2Paid)})
            </span>
            <span>{partnerName}: {user2Pct}%</span>
            <span className="w-2.5 h-2.5 rounded-full bg-[#EC4899]" />
          </div>
        </div>

        {/* Barra Bicolor */}
        <div className="w-full h-3 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden flex">
          <div
            style={{ width: `${Math.max(user1Pct, 5)}%` }}
            className="h-full bg-brand-petrol transition-all duration-500 rounded-l-full"
            title={`${user1Name}: ${user1Pct}%`}
          />
          <div
            style={{ width: `${Math.max(user2Pct, 5)}%` }}
            className="h-full bg-[#EC4899] transition-all duration-500 rounded-r-full"
            title={`${partnerName}: ${user2Pct}%`}
          />
        </div>

        {/* Texto de Acerto / Liquidação */}
        {coupleBalance?.settlementText && (
          <div className="flex items-center gap-2 pt-1 text-xs text-slate-700 dark:text-slate-300">
            <ArrowRightLeft className="w-3.5 h-3.5 text-app-accent shrink-0" />
            <span className="font-semibold text-[11px]">
              {coupleBalance.settlementText}
            </span>
          </div>
        )}
      </div>

      {/* Lista Detalhada das Contas da Casa com Indicação Visual de Quem Paga */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-bold text-app-text dark:text-white text-[11px] uppercase tracking-wider">
            Contas da Casa
          </span>
          <button
            onClick={() => onNavigateToTransactions?.('all')}
            className="text-[11px] font-semibold text-app-accent hover:underline"
          >
            Ver todas
          </button>
        </div>

        {sharedTransactions.length === 0 ? (
          <div className="py-6 text-center text-app-muted text-xs">
            Nenhuma despesa compartilhada registrada neste mês.
          </div>
        ) : (
          <div className="divide-y divide-app-border">
            {sharedTransactions.map((tx) => {
              const isPaidByMe = tx.paidByUserId === user?.id;
              const payerLabel = isPaidByMe ? user1Name : partnerName;

              return (
                <div key={tx.id} className="py-2.5 flex items-center justify-between text-xs gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-app-text dark:text-white truncate">
                      {tx.description}
                    </div>
                    <div className="text-[11px] text-app-muted flex items-center gap-1.5 mt-0.5">
                      <span>{tx.categoryName || 'Moradia'}</span>
                      <span>·</span>
                      <span
                        className={`font-semibold inline-flex items-center gap-1 ${
                          isPaidByMe ? 'text-app-accent' : 'text-[#EC4899]'
                        }`}
                      >
                        <User className="w-3 h-3" />
                        Paga por {payerLabel}
                      </span>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="font-extrabold num-tabular text-app-text dark:text-white">
                      {displayMoney(tx.amountCents)}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {tx.status === 'paid' ? 'Pago' : 'Pendente'}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
