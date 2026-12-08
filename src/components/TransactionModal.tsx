import { OverlayMotion } from './OverlayMotion';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { X, ArrowDownRight, ArrowUpRight, ArrowRightLeft, Layers, Calendar } from 'lucide-react';
import {
  Category,
  FinancialAccount,
  SplitType,
  Transaction,
  TransactionStatus,
  TransactionType,
  VisibilityType,
} from '../types/finance';
import { CurrencyInput } from './CurrencyInput';
import { useAuth } from '../context/AuthContext';
import { getTodayDateString } from '../utils/date';

interface TransactionModalProps {
  isOpen: boolean;
  initialType?: 'income' | 'expense';
  onClose: () => void;
  onSave: (tx: any, isInstallment?: boolean, totalInstallments?: number, applyToFuture?: boolean) => Promise<void>;
  editingTx: Transaction | null;
  categories: Category[];
  recentTransactions?: Transaction[];
  accounts: FinancialAccount[];
}

export const TransactionModal: React.FC<TransactionModalProps> = ({
  isOpen,
  initialType = 'expense',
  onClose,
  onSave,
  editingTx,
  categories,
  recentTransactions = [],
  accounts,
}) => {
  const { user, space, viewMode } = useAuth();

  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const submitting = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const focusAmount = () => formRef.current?.querySelector<HTMLInputElement>('#transaction-amount')?.focus();
  const [amountCents, setAmountCents] = useState(0);
  const [type, setType] = useState<TransactionType>('expense');
  const [categoryId, setCategoryId] = useState('');
  const [showCategorySelect, setShowCategorySelect] = useState(false);
  const [accountId, setAccountId] = useState('');
  const [targetAccountId, setTargetAccountId] = useState('');
  const [dueDate, setDueDate] = useState(getTodayDateString());
  const [showCustomDate, setShowCustomDate] = useState(false);
  const [paymentDate, setPaymentDate] = useState<string | null>(null);
  const [status, setStatus] = useState<TransactionStatus>('paid');
  const [visibility, setVisibility] = useState<VisibilityType>(viewMode === 'shared' ? 'shared' : 'personal');
  const [paidByUserId, setPaidByUserId] = useState(user?.id || '');
  const [splitType, setSplitType] = useState<SplitType>('equal');
  const [splitUserPercent, setSplitUserPercent] = useState<number>(50);
  const [customSplitOpen, setCustomSplitOpen] = useState(false);
  const [notes, setNotes] = useState('');

  // Parcelamento
  const [isInstallment, setIsInstallment] = useState(false);
  const [installmentsCount, setInstallmentsCount] = useState<number>(2);

  // Recorrência
  const [applyToFuture, setApplyToFuture] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setShowCategorySelect(false);
      setShowCustomDate(false);
      setCustomSplitOpen(editingTx?.splitType === 'custom' && editingTx.splitUserPercent !== 100);
      setFormError('');
    }
    if (editingTx) {
      setDescription(editingTx.description);
      setAmountCents(editingTx.amountCents);
      setType(editingTx.type);
      const defaultCat = categories.find((c) => c.type === editingTx.type) || categories[0];
      setCategoryId(editingTx.categoryId || defaultCat?.id || '');
      setAccountId(editingTx.accountId || accounts[0]?.id || '');
      setTargetAccountId(editingTx.targetAccountId || '');
      setDueDate(editingTx.dueDate);
      setPaymentDate(editingTx.paymentDate || null);
      setStatus(editingTx.status);
      setVisibility(editingTx.visibility);
      setPaidByUserId(editingTx.paidByUserId || user?.id || '');
      setSplitType(editingTx.splitType || 'equal');
      setSplitUserPercent(editingTx.splitUserPercent ?? 50);
      setNotes(editingTx.notes || '');
      setIsInstallment(false);
      setApplyToFuture(false);
    } else {
      setDescription('');
      setAmountCents(0);
      setType(initialType);
      const defaultExpCat = categories.find((c) => c.type === initialType) || categories[0];
      setCategoryId(defaultExpCat?.id || '');
      setAccountId(accounts[0]?.id || '');
      setTargetAccountId('');
      setDueDate(getTodayDateString());
      setPaymentDate(getTodayDateString());
      setStatus(initialType === 'income' ? 'received' : 'paid');
      setVisibility(viewMode === 'shared' ? 'shared' : 'personal');
      setPaidByUserId(user?.id || '');
      setSplitType('equal');
      setSplitUserPercent(50);
      setNotes('');
      setIsInstallment(false);
      setInstallmentsCount(2);
      setApplyToFuture(false);
    }
  }, [editingTx, isOpen, initialType, viewMode, user]);

  const filteredCategories = categories.filter((category) => category.type === type);
  const selectedCategoryId = filteredCategories.some((category) => category.id === categoryId)
    ? categoryId
    : filteredCategories[0]?.id ?? '';
  const categoryUsage = new Map<string, number>();
  for (const transaction of recentTransactions) {
    if (transaction.type === type && transaction.categoryId) {
      categoryUsage.set(transaction.categoryId, (categoryUsage.get(transaction.categoryId) ?? 0) + 1);
    }
  }
  const frequentCategories = [...filteredCategories]
    .sort((left, right) => (categoryUsage.get(right.id) ?? 0) - (categoryUsage.get(left.id) ?? 0))
    .slice(0, 4);
  const selectedIsFrequent = frequentCategories.some(category => category.id === selectedCategoryId);

  const today = getTodayDateString();
  const previousDay = new Date();
  previousDay.setDate(previousDay.getDate() - 1);
  const yesterday = getTodayDateString(previousDay);
  const customDate = showCustomDate || (dueDate !== today && dueDate !== yesterday);
  const chooseDate = (date: string) => {
    setDueDate(date);
    if (!editingTx?.id && status !== 'pending') setPaymentDate(date || null);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting.current) return;
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
      setFormError('Informe um valor maior que zero.');
      focusAmount();
      return;
    }
    if (!description.trim() || !dueDate) {
      setFormError('Preencha a descrição e a data do lançamento.');
      return;
    }
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    submitting.current = true;
    setIsSaving(true);
    setFormError('');

    try {
      await onSave(
      {
        description: description.trim(),
        amountCents,
        type,
        categoryId: type === 'transfer' ? '' : selectedCategoryId,
        accountId,
        targetAccountId: type === 'transfer' ? targetAccountId : null,
        dueDate,
        paymentDate: status === 'paid' || status === 'received' ? paymentDate || dueDate : null,
        status,
        visibility,
        paidByUserId: visibility === 'shared' ? paidByUserId : user?.id,
        splitType: visibility === 'shared' ? splitType : undefined,
        splitUserPercent: visibility === 'shared' ? splitUserPercent : undefined,
        notes: notes.trim() || undefined,
        id: editingTx?.id,
      },
      !editingTx && isInstallment,
      installmentsCount,
      applyToFuture
      );
      if (!editingTx?.id && submitter?.value === 'another') {
        setAmountCents(0);
        setDescription('');
        setNotes('');
        setIsInstallment(false);
        setInstallmentsCount(2);
        setShowCategorySelect(false);
        setShowCustomDate(false);
        setDueDate(today);
        setPaymentDate(status === 'pending' ? null : today);
        const details = formRef.current?.querySelector<HTMLDetailsElement>('details');
        if (details) details.open = false;
        focusAmount();
      } else {
        onClose();
      }
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Não foi possível salvar o lançamento.');
    } finally {
      submitting.current = false;
      setIsSaving(false);
    }
  };

  return (
    <OverlayMotion open={isOpen}>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-brand-ink/75 backdrop-blur-sm">
        <div className="motion-panel bg-app-surface border border-app-border rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
          {/* Header */}
          <div className="flex items-center justify-between p-4 sm:p-5 border-b border-app-border shrink-0">
            <h2 className="text-base font-bold text-app-text">
              {editingTx && editingTx.id ? 'Editar Lançamento' : 'Novo Lançamento'}
            </h2>
            <button
              onClick={onClose}
              aria-label="Fechar lançamento"
              className="p-1.5 text-app-muted hover:text-app-text rounded-lg hover:bg-app-highlight"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Formulário com Scroll */}
          <form ref={formRef} onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1 text-xs">
            <div className="space-y-1.5">
              <label htmlFor="transaction-amount" className="font-medium text-app-muted">Valor</label>
              <CurrencyInput
                valueCents={amountCents}
                onChangeCents={setAmountCents}
                id="transaction-amount"
                autoFocus
                className="w-full bg-app-canvas border border-app-border rounded-xl px-3.5 py-2 text-[40px] leading-tight num-tabular font-bold text-app-text focus:outline-none focus:border-app-accent"
              />
            </div>

            {/* Seletor de Tipo: Despesa, Receita ou Transferência */}
            <div className="grid grid-cols-3 gap-1.5 bg-app-canvas p-1 rounded-xl border border-app-border">
              <button
                type="button"
                onClick={() => {
                  setType('expense');
                  if (status === 'received') setStatus('paid');
                }}
                className={`py-2 rounded-lg font-bold flex items-center justify-center gap-1.5 transition-colors ${
                  type === 'expense'
                    ? 'bg-app-negative/12 text-app-negative'
                    : 'text-app-muted hover:text-app-text'
                }`}
              >
                <ArrowDownRight className="w-4 h-4" />
                <span>Despesa</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setType('income');
                  if (status === 'paid') setStatus('received');
                }}
                className={`py-2 rounded-lg font-bold flex items-center justify-center gap-1.5 transition-colors ${
                  type === 'income'
                    ? 'bg-app-positive/12 text-app-positive'
                    : 'text-app-muted hover:text-app-text'
                }`}
              >
                <ArrowUpRight className="w-4 h-4" />
                <span>Receita</span>
              </button>

              <button
                type="button"
                onClick={() => setType('transfer')}
                className={`py-2 rounded-lg font-bold flex items-center justify-center gap-1.5 transition-colors ${
                  type === 'transfer'
                    ? 'bg-app-highlight text-app-accent'
                    : 'text-app-muted hover:text-app-text'
                }`}
              >
                <ArrowRightLeft className="w-4 h-4" />
                <span>Transferência</span>
              </button>
            </div>

            {/* Descrição & Valor */}
            <div className="space-y-1.5">
              <label className="font-medium text-app-muted">Descrição</label>
              <input
                type="text"
                required={amountCents > 0}
                placeholder="Ex: Supermercado, Aluguel, Salário, Internet..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full bg-app-canvas border border-app-border rounded-xl px-3.5 py-2 text-xs text-app-text focus:outline-none focus:border-app-accent"
              />
            </div>

            <div>
              <div className="space-y-1.5">
                <label className="font-medium text-app-muted">
                  {status === 'pending' ? 'Data de vencimento' : 'Data da movimentação'}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {[['Hoje', today], ['Ontem', yesterday]].map(([label, date]) => (
                    <button key={date} type="button" aria-pressed={!customDate && dueDate === date}
                      onClick={() => { setShowCustomDate(false); chooseDate(date); }}
                      className={`px-2.5 py-1.5 rounded-full border ${!customDate && dueDate === date ? 'bg-app-highlight border-app-accent text-app-accent font-bold' : 'border-app-border text-app-muted'}`}>
                      {label}
                    </button>
                  ))}
                  <button type="button" aria-expanded={customDate} onClick={() => setShowCustomDate(true)}
                    className="px-2.5 py-1.5 rounded-full border border-app-border text-app-accent font-semibold">
                    Outra data
                  </button>
                </div>
                {customDate && <input
                  type="date"
                  aria-label={status === 'pending' ? 'Data de vencimento' : 'Data da movimentação'}
                  required={amountCents > 0}
                  value={dueDate}
                  onChange={(e) => chooseDate(e.target.value)}
                  className="w-full bg-app-canvas border border-app-border rounded-xl px-3 py-2 text-xs text-app-text num-tabular focus:outline-none focus:border-app-accent"
                />}
              </div>
            </div>

            {/* Status do Lançamento: Pago/Recebido vs Pendente */}
            <div className="space-y-1.5">
              <label className="font-medium text-app-muted">Status</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={status === 'paid' || status === 'received'}
                  onClick={() => {
                    setStatus(type === 'income' ? 'received' : 'paid');
                    if (!paymentDate) setPaymentDate(dueDate);
                  }}
                  className={`py-2 rounded-full border text-center font-bold transition-colors ${
                    status === 'paid' || status === 'received'
                      ? 'bg-app-positive/10 border-app-positive text-app-positive'
                      : 'border-app-border text-app-muted hover:text-app-text'
                  }`}
                >
                  {type === 'income' ? 'Já recebido' : 'Já pago'}
                </button>

                <button
                  type="button"
                  aria-pressed={status === 'pending'}
                  onClick={() => {
                    setStatus('pending');
                    setPaymentDate(null);
                  }}
                  className={`py-2 rounded-full border text-center font-bold transition-colors ${
                    status === 'pending'
                      ? 'bg-app-warning/10 border-app-warning text-app-warning'
                      : 'border-app-border text-app-muted hover:text-app-text'
                  }`}
                >
                  {type === 'income' ? 'A receber' : 'A pagar'}
                </button>
              </div>
            </div>

            {/* Seletor de Contas e Categorias */}
            {type === 'transfer' ? (
              <div className="grid grid-cols-2 gap-3 bg-app-canvas/60 p-3 rounded-xl border border-app-border">
                <div className="space-y-1.5">
                  <label className="font-medium text-app-muted">Da Conta (Origem)</label>
                  <select
                    value={accountId}
                    onChange={(e) => setAccountId(e.target.value)}
                    className="w-full bg-app-surface border border-app-border rounded-xl px-2.5 py-1.5 text-xs text-app-text"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="font-medium text-app-muted">Para a Conta (Destino)</label>
                  <select
                    value={targetAccountId}
                    onChange={(e) => setTargetAccountId(e.target.value)}
                    className="w-full bg-app-surface border border-app-border rounded-xl px-2.5 py-1.5 text-xs text-app-text"
                  >
                    <option value="">Selecione a conta destino...</option>
                    {accounts.filter((a) => a.id !== accountId).map((a) => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <div>
                <div className="space-y-1.5">
                  <label className="font-medium text-app-muted">Categoria</label>
                  <div className="flex flex-wrap gap-1.5">
                    {frequentCategories.map(category => (
                      <button key={category.id} type="button" aria-pressed={selectedCategoryId === category.id}
                        onClick={() => { setCategoryId(category.id); setShowCategorySelect(false); }}
                        className={`px-2.5 py-1.5 rounded-full border ${selectedCategoryId === category.id ? 'bg-app-highlight border-app-accent text-app-accent font-bold' : 'border-app-border text-app-muted'}`}>
                        {category.name}
                      </button>
                    ))}
                    {filteredCategories.length > frequentCategories.length && (
                      <button type="button" aria-expanded={showCategorySelect || !selectedIsFrequent}
                        onClick={() => setShowCategorySelect(!showCategorySelect)}
                        className="px-2.5 py-1.5 rounded-full border border-app-border text-app-accent font-semibold">
                        Outras
                      </button>
                    )}
                  </div>
                  {(showCategorySelect || (selectedCategoryId && !selectedIsFrequent)) && <select
                    aria-label="Outras categorias"
                    value={selectedCategoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full bg-app-canvas border border-app-border rounded-xl px-3 py-2 text-xs text-app-text focus:outline-none focus:border-app-accent"
                  >
                    {filteredCategories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>}
                </div>


              </div>
            )}

            {/* Opção de Recorrência se estiver editando uma recorrência */}
            {editingTx?.parentRecurrenceId && (
              <div className="bg-app-canvas/60 p-3 rounded-xl border border-app-border">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyToFuture}
                    onChange={(e) => setApplyToFuture(e.target.checked)}
                    className="w-4 h-4 rounded accent-app-accent focus:ring-0 cursor-pointer"
                  />
                  <span className="text-app-muted">
                    Aplicar alterações também às próximas ocorrências/parcelas futuras?
                  </span>
                </label>
              </div>
            )}

            {/* Visibilidade e Divisão (Pessoal vs Compartilhado) */}
            {space?.status === 'active' && (
              <div className="bg-app-canvas/70 p-3.5 rounded-xl border border-app-border space-y-3">
                <div className="space-y-1.5">
                  <label className="font-semibold text-app-muted">Visibilidade do Lançamento</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setVisibility('personal')}
                      className={`py-1.5 rounded-lg border text-center font-medium transition-colors ${
                        visibility === 'personal'
                          ? 'bg-app-positive/10 border-app-positive text-app-positive'
                          : 'border-app-border text-app-muted hover:text-app-text'
                      }`}
                    >
                      Pessoal (Somente Eu)
                    </button>
                    <button
                      type="button"
                      onClick={() => setVisibility('shared')}
                      className={`py-1.5 rounded-lg border text-center font-medium transition-colors ${
                        visibility === 'shared'
                          ? 'bg-app-highlight border-app-accent text-app-accent font-bold'
                          : 'border-app-border text-app-muted hover:text-app-text'
                      }`}
                    >
                      Nosso Espaço (Casal)
                    </button>
                  </div>
                </div>

                {visibility === 'shared' && type === 'expense' && (
                  <div className="space-y-2 pt-2 border-t border-app-border">
                    <div className="space-y-1">
                      <label className="text-[11px] text-app-muted">Quem pagou?</label>
                      <select
                        aria-label="Quem pagou?"
                        value={paidByUserId}
                        onChange={(e) => setPaidByUserId(e.target.value)}
                        className="w-full bg-app-surface border border-app-border rounded-lg px-2.5 py-1.5 text-xs text-app-text"
                      >
                        <option value={user?.id}>Eu</option>
                        {space.partnerId && space.partnerName && (
                          <option value={space.partnerId === user?.id ? space.creatorId : space.partnerId}>
                            {space.partnerName} (Parceiro(a))
                          </option>
                        )}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] text-app-muted">Dividir</span>
                      <div className="flex flex-wrap gap-1.5">
                        {(['50/50', 'Só meu', 'Personalizado'] as const).map(option => {
                          const active = option === '50/50' ? splitType === 'equal'
                            : option === 'Só meu' ? splitType === 'custom' && splitUserPercent === 100 && !customSplitOpen
                            : customSplitOpen;
                          return (
                            <button key={option} type="button" aria-pressed={active}
                              onClick={() => {
                                setCustomSplitOpen(option === 'Personalizado');
                                setSplitType(option === '50/50' ? 'equal' : 'custom');
                                if (option !== 'Personalizado') setSplitUserPercent(option === 'Só meu' ? 100 : 50);
                              }}
                              className={`px-2.5 py-1.5 rounded-full border ${active ? 'bg-app-highlight border-app-accent text-app-accent font-bold' : 'border-app-border text-app-muted'}`}>
                              {option}
                            </button>
                          );
                        })}
                      </div>
                      {customSplitOpen && (
                        <label className="flex items-center gap-2 pt-1 text-[11px] text-app-muted">
                          Minha parte
                          <input type="number" min={0} max={100} value={splitUserPercent}
                            onChange={event => setSplitUserPercent(Math.min(100, Math.max(0, Number(event.target.value))))}
                            className="w-16 rounded-lg border border-app-border bg-app-surface px-2 py-1 text-app-text" />
                          %
                        </label>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            <details className="rounded-xl border border-app-border bg-app-canvas/60 p-3">
              <summary className="cursor-pointer font-bold text-app-text">Mais detalhes</summary>
              <div className="mt-3 space-y-3">
                {type !== 'transfer' && (
                <div className="space-y-1.5">
                  <label className="font-medium text-app-muted">Conta Financeira</label>
                  <select
                    value={accountId}
                    onChange={(e) => setAccountId(e.target.value)}
                    className="w-full bg-app-canvas border border-app-border rounded-xl px-3 py-2 text-xs text-app-text focus:outline-none focus:border-app-accent"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                </div>
                )}
            {/* Opção de Parcelamento (somente ao criar novo lançamento) */}
            {!editingTx && type === 'expense' && (
              <div className="bg-app-canvas/60 p-3 rounded-xl border border-app-border space-y-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isInstallment}
                    onChange={(e) => setIsInstallment(e.target.checked)}
                    className="w-4 h-4 rounded accent-app-accent focus:ring-0 cursor-pointer"
                  />
                  <span className="font-semibold text-app-text">Compra Parcelada?</span>
                </label>

                {isInstallment && (
                  <div className="pt-2 flex items-center justify-between gap-3 text-app-muted">
                    <span>Número de Parcelas</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min="2"
                        max="36"
                        value={installmentsCount}
                        onChange={(e) => setInstallmentsCount(parseInt(e.target.value) || 2)}
                        className="w-20 bg-app-surface border border-app-border rounded-lg px-2.5 py-1 text-center num-tabular font-bold text-app-text text-xs"
                      />
                      <span>vezes</span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Observações */}
            <div className="space-y-1.5">
              <label className="font-medium text-app-muted">Observações (opcional)</label>
              <input
                type="text"
                placeholder="Ex: Anotações da compra..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full bg-app-canvas border border-app-border rounded-xl px-3.5 py-2 text-xs text-app-text focus:outline-none focus:border-app-accent"
              />
            </div>

              </div>
            </details>

            {formError && <p role="alert" className="font-semibold text-app-negative">{formError}</p>}
            {/* Footer / Ações */}
            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-app-border">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-app-muted hover:text-app-text"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2 text-xs font-bold text-brand-ink bg-brand-lime hover:bg-brand-lime-hover rounded-xl shadow-md transition-all disabled:opacity-50"
              >
                {isSaving ? 'Salvando…' : 'Salvar'}
              </button>
              {!editingTx?.id && (
                <button type="submit" value="another" disabled={isSaving}
                  className="px-3 py-2 rounded-xl border border-app-border text-xs font-bold text-app-accent hover:bg-app-highlight disabled:opacity-50">
                  Salvar e adicionar outro
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    </OverlayMotion>
  );
};
