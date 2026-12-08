import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Building2, FolderKanban, Plus } from 'lucide-react';
import { apiRequest } from '../services/api';
import { formatCentsToBRL as money, parseStringToCents } from '../utils/currency';
import { formatDateToBR, formatMonthName, getTodayDateString } from '../utils/date';
import type { Category, FinancialAccount, Transaction, ViewSpaceMode } from '../types/finance';
import { PLAN_TYPES, PROPERTY_COSTS, VENDOR_STATES, type PlanView, type Vendor } from '../types/planning';
import { CurrencyInput } from './CurrencyInput';

const card = 'motion-card rounded-2xl border border-[#E4E9F2] bg-white p-4 dark:border-slate-800 dark:bg-dark-surface sm:p-5';
const control = 'block w-full min-w-0 rounded-xl border border-slate-300 bg-transparent px-3 py-2 text-sm text-inherit dark:border-slate-600 dark:bg-dark-surface';
const primary = 'inline-flex items-center gap-2 rounded-xl bg-brand-petrol px-4 py-2 text-sm font-bold text-white disabled:opacity-50';
const secondary = 'rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold dark:border-slate-600';
const grid = 'grid gap-3 sm:grid-cols-2';
const value = (data: FormData, name: string) => String(data.get(name) ?? '');
const formMoney = (data: FormData, name: string) => parseStringToCents(value(data, name));

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid min-w-0 gap-1 text-sm font-semibold">{label}{children}</label>;
}

function MoneyInput({ name, amount = 0, required = false }: { name: string; amount?: number; required?: boolean }) {
  const [cents, setCents] = useState(amount);
  return <CurrencyInput name={name} valueCents={cents} onChangeCents={setCents} className={control} required={required} />;
}

function AmountBars({ title, entries }: { title: string; entries: [string, number][] }) {
  if (!entries.length) return null;
  const scale = Math.max(1, ...entries.map(([, amount]) => amount));
  return <div className="grid gap-2">
    <h4 className="font-bold">{title}</h4>
    {entries.map(([label, amount]) => <div key={label} className="grid gap-1 text-sm">
      <div className="flex flex-wrap justify-between gap-1"><span>{label}</span><strong>{money(amount)}</strong></div>
      <progress aria-label={label} className="h-2 w-full accent-app-accent" value={amount} max={scale} />
    </div>)}
  </div>;
}

function totalsBy<T>(items: T[], label: (item: T) => string, amount: (item: T) => number) {
  const totals = new Map<string, number>();
  for (const item of items) {
    const name = label(item);
    totals.set(name, (totals.get(name) ?? 0) + amount(item));
  }
  return [...totals];
}

type Props = {
  mode: 'property' | 'projects';
  viewMode: ViewSpaceMode;
  userId: string;
  archivedProjectId?: string;
  accounts: FinancialAccount[];
  categories: Category[];
  onFinanceChange: () => Promise<void>;
};

export function PlanningView({ mode, viewMode, userId, archivedProjectId, accounts, categories, onFinanceChange }: Props) {
  const [plans, setPlans] = useState<PlanView[] | null>(null);
  const [selected, setSelected] = useState(archivedProjectId ?? '');
  const [editing, setEditing] = useState<'new' | 'edit' | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [commitmentType, setCommitmentType] = useState<'expense' | 'income'>('expense');
  const [vendor, setVendor] = useState<Vendor | null>(null);
  const [period, setPeriod] = useState('');
  const [businessCategory, setBusinessCategory] = useState('');
  const [available, setAvailable] = useState<Transaction[] | null>(null);
  const [revision, setRevision] = useState(0);
  const activeWrite = useRef(false);
  const planKey = useRef('');
  const commitmentKey = useRef('');
  const vendorKey = useRef('');
  const businessKey = useRef('');
  const query = `?viewMode=${viewMode}`;
  const property = mode === 'property';
  const title = property ? 'Imóveis' : archivedProjectId ? 'Projeto original' : 'Projetos';
  const filteredPlans = (plans ?? []).filter(plan => (plan.type === 'property') === property && (!archivedProjectId || plan.id === archivedProjectId));
  const plan = filteredPlans.find(item => item.id === selected) ?? filteredPlans[0];

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    void apiRequest<{ plans: PlanView[] }>('/api/planning' + query, { signal: controller.signal })
      .then(result => setPlans(result.plans))
      .catch((cause: Error) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [query, refresh]);

  const save = async (path: string, payload: object, method = 'PUT', financial = false) => {
    if (activeWrite.current) return false;
    activeWrite.current = true;
    setBusy(true);
    setError('');
    try {
      const { plan: saved } = await apiRequest<{ plan: PlanView }>(`/api/planning/${path}${query}`, {
        method, body: JSON.stringify(payload),
      });
      setPlans(items => [...(items ?? []).filter(item => item.id !== saved.id), saved]);
      setSelected(saved.id);
      if (financial) await onFinanceChange();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível salvar.');
      return false;
    } finally {
      activeWrite.current = false;
      setBusy(false);
    }
  };

  const submitPlan = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    planKey.current ||= crypto.randomUUID();
    const current = editing === 'edit' ? plan : null;
    if (await save(current?.id ?? planKey.current, {
      ...Object.fromEntries(data), create: !current,
      type: property ? 'property' : value(data, 'type'),
      budgetCents: formMoney(data, 'budgetCents'), downPaymentCents: formMoney(data, 'downPaymentCents'),
    })) {
      setEditing(null);
      planKey.current = '';
    }
  };

  const submitCommitment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!plan) return;
    const data = new FormData(event.currentTarget);
    commitmentKey.current ||= crypto.randomUUID();
    if (await save(`${plan.id}/commitments`, {
      ...Object.fromEntries(data), requestId: commitmentKey.current, amountCents: formMoney(data, 'amountCents'),
      count: Number(value(data, 'count') || 1), interval: Number(value(data, 'interval') || 1),
      splitUserPercent: Number(value(data, 'splitUserPercent') || 50),
    }, 'POST', true)) {
      commitmentKey.current = '';
      setRevision(previous => previous + 1);
      setAvailable(null);
    }
  };

  const submitVendor = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!plan) return;
    const data = new FormData(event.currentTarget);
    vendorKey.current ||= crypto.randomUUID();
    if (await save(`${plan.id}/vendors/${vendor?.id ?? vendorKey.current}`, {
      ...Object.fromEntries(data), quoteCents: formMoney(data, 'quoteCents'), depositCents: formMoney(data, 'depositCents'),
    })) {
      vendorKey.current = '';
      setVendor(null);
      setRevision(previous => previous + 1);
    }
  };

  const submitBusiness = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!plan) return;
    const data = new FormData(event.currentTarget);
    businessKey.current ||= crypto.randomUUID();
    if (await save(`${plan.id}/business/${businessKey.current}`, {
      ...Object.fromEntries(data), amountCents: formMoney(data, 'amountCents'),
    })) {
      businessKey.current = '';
      setRevision(previous => previous + 1);
    }
  };

  const choosePlan = (id: string) => {
    setSelected(id);
    setEditing(null);
    setCommitmentType('expense');
    setVendor(null);
    setAvailable(null);
    setPeriod('');
    setBusinessCategory('');
    setError('');
    planKey.current = '';
    commitmentKey.current = '';
    vendorKey.current = '';
    businessKey.current = '';
  };

  const loadExisting = async () => {
    setError('');
    setBusy(true);
    try {
      const { transactions } = await apiRequest<{ transactions: Transaction[] }>('/api/transactions' + query);
      const linked = new Set((plans ?? []).flatMap(item => item.commitments.map(entry => entry.transaction.id)));
      setAvailable(transactions.filter(tx => !linked.has(tx.id) && tx.type !== 'transfer' &&
        (!property || tx.type === 'expense') && (viewMode === 'shared' || tx.visibility === 'personal')));
    } catch {
      setError('Não foi possível buscar os lançamentos.');
    } finally {
      setBusy(false);
    }
  };

  const brand = property ? <Building2 className="h-6 w-6 text-app-accent" /> : <FolderKanban className="h-6 w-6 text-app-accent" />;
  const editPlan = editing === 'edit' ? plan : undefined;
  const commitments = [...(plan?.commitments ?? [])].sort((a, b) => a.transaction.dueDate.localeCompare(b.transaction.dueDate));
  const expenses = commitments.filter(item => item.transaction.type === 'expense');
  const paid = expenses.filter(item => item.transaction.status === 'paid');
  const pending = expenses.filter(item => item.transaction.status === 'pending');
  const paidCents = paid.reduce((total, item) => total + item.transaction.amountCents, 0);
  const pendingCents = pending.reduce((total, item) => total + item.transaction.amountCents, 0);
  const received = commitments.filter(item => item.transaction.type === 'income' && item.transaction.status !== 'pending')
    .reduce((total, item) => total + item.transaction.amountCents, 0);
  const additional = expenses.filter(item => ['fee', 'additional'].includes(item.kind));
  const principalPaid = paid.filter(item => !['fee', 'additional'].includes(item.kind))
    .reduce((total, item) => total + item.transaction.amountCents, 0);
  const remaining = Math.max(0, (plan?.budgetCents ?? 0) - (property ? principalPaid : paidCents));
  const percentage = plan?.budgetCents ? Math.min(100, (property ? principalPaid : paidCents) / plan.budgetCents * 100) : 0;

  const paymentsByMonth = totalsBy(
    paid.filter(item => item.transaction.paymentDate)
      .sort((a, b) => a.transaction.paymentDate!.localeCompare(b.transaction.paymentDate!)),
    item => formatMonthName(item.transaction.paymentDate!.slice(0, 7)), item => item.transaction.amountCents,
  );
  const costsByCategory = totalsBy(expenses, ({ transaction }) =>
    categories.find(category => category.id === transaction.categoryId)?.name ?? 'Geral',
  item => item.transaction.amountCents);
  return (
    <section className="grid gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-xl font-extrabold">{brand}{title}</h2>
        {!archivedProjectId && <button className={primary} disabled={busy || !plans} onClick={() => { planKey.current = ''; setEditing('new'); }}>
          <Plus className="h-4 w-4" />{property ? 'Novo imóvel' : 'Novo projeto'}
        </button>}
      </header>
      {error && <div role="alert" className="rounded-xl bg-amber-100 p-3 text-sm text-amber-950">{error}
        {!plans && <button className="ml-3 font-bold underline" onClick={() => setRefresh(previous => previous + 1)}>Tentar novamente</button>}
      </div>}
      {!plans && !error && <p role="status">Carregando {title.toLowerCase()}…</p>}
      {!archivedProjectId && filteredPlans.length > 0 && <Field label={property ? 'Imóvel' : 'Projeto'}>
        <select className={control} value={plan?.id} disabled={busy} onChange={event => choosePlan(event.target.value)}>
          {filteredPlans.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </Field>}
      {plans && filteredPlans.length === 0 && !editing && <p className={card}>{property ? 'Cadastre um imóvel para acompanhar seus compromissos.' : archivedProjectId ? 'O projeto original não está disponível neste espaço.' : 'Crie um projeto para acompanhar seu orçamento.'}</p>}

      {editing && (
        <form key={editing + (editPlan?.id ?? '')} className={`${card} grid gap-4`} onSubmit={submitPlan}>
          <fieldset disabled={busy} className={grid}>
            <Field label="Nome"><input className={control} name="name" defaultValue={editPlan?.name} required maxLength={100} /></Field>
            {!property && !editPlan && <Field label="Modelo"><select className={control} name="type">
              {Object.entries(PLAN_TYPES).filter(([type]) => type !== 'property' && (viewMode === 'me' || type !== 'business'))
                .map(([type, label]) => <option key={type} value={type}>{label}</option>)}
            </select></Field>}
            <Field label={property ? 'Valor do imóvel' : 'Orçamento ou meta'}><MoneyInput name="budgetCents" amount={editPlan?.budgetCents} /></Field>
            {property && <>
              <Field label="Entrada prevista"><MoneyInput name="downPaymentCents" amount={editPlan?.downPaymentCents} /></Field>
              <Field label="Endereço"><input className={control} name="address" defaultValue={editPlan?.address} maxLength={500} /></Field>
              <Field label="Instituição financeira"><input className={control} name="institution" defaultValue={editPlan?.institution} maxLength={500} /></Field>
              <Field label="Condições de pagamento"><textarea className={control} name="terms" defaultValue={editPlan?.terms} maxLength={500} /></Field>
            </>}
            <Field label={property ? 'Data da compra' : 'Data de início'}><input className={control} type="date" name="startDate" defaultValue={editPlan?.startDate} /></Field>
            <Field label={property ? 'Previsão de entrega' : 'Previsão de conclusão'}><input className={control} type="date" name="endDate" defaultValue={editPlan?.endDate} /></Field>
            <Field label="Link do documento"><input className={control} type="url" name="documentUrl" defaultValue={editPlan?.documentUrl} maxLength={1500} /></Field>
            {!property && <Field label="Link da capa"><input className={control} type="url" name="coverUrl" defaultValue={editPlan?.coverUrl} maxLength={1500} /></Field>}
            <Field label="Observações"><textarea className={control} name="description" defaultValue={editPlan?.description} maxLength={2000} /></Field>
            <div className="flex flex-wrap items-end gap-2">
              <button className={primary}>Salvar</button>
              <button type="button" className={secondary} onClick={() => setEditing(null)}>Cancelar</button>
            </div>
          </fieldset>
        </form>
      )}

      {plan && !editing && (
        <>
          <article className={card}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-app-accent">{PLAN_TYPES[plan.type]}</p>
                <h3 className="break-words text-xl font-extrabold">{plan.name}</h3>
                {plan.address && <p className="break-words text-sm">{plan.address}</p>}
              </div>
              <button className={secondary} disabled={busy} onClick={() => setEditing('edit')}>Editar cadastro</button>
            </div>
            <div className="mt-3 grid gap-1 break-words text-sm text-slate-600 dark:text-slate-300">
              {plan.description && <p className="whitespace-pre-wrap">{plan.description}</p>}
              {plan.terms && <p>{plan.terms}</p>}
              {plan.institution && <p>{plan.institution}</p>}
              {plan.startDate && <p>Início em {formatDateToBR(plan.startDate)}</p>}
              {plan.endDate && <p>Previsão em {formatDateToBR(plan.endDate)}</p>}
              {plan.documentUrl && <a className="w-fit font-semibold underline" href={plan.documentUrl} target="_blank" rel="noreferrer">Abrir documento</a>}
              {plan.coverUrl && <a className="w-fit font-semibold underline" href={plan.coverUrl} target="_blank" rel="noreferrer">Abrir capa</a>}
            </div>
            {plan.type !== 'business' && <>
              <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  [property ? 'Valor do imóvel' : 'Orçamento', plan.budgetCents],
                  [property ? 'Total desembolsado' : 'Total pago', paidCents],
                  [property ? 'Falta quitar do imóvel' : 'Orçamento disponível', remaining],
                  ['Compromissos a pagar', pendingCents],
                  property ? ['Entrada prevista', plan.downPaymentCents] : ['Receitas recebidas', received],
                  property ? ['Taxas e custos cadastrados', additional.reduce((total, item) => total + item.transaction.amountCents, 0)] :
                    ['Despesas cadastradas', paidCents + pendingCents],
                ].map(([label, amount]) => <div key={label} className="min-w-0 rounded-xl bg-slate-50 p-3 dark:bg-slate-900">
                  <dt className="text-xs">{label}</dt><dd className="break-words font-bold">{money(Number(amount))}</dd>
                </div>)}
              </dl>
              {property && <div className="mt-4 grid gap-1 text-sm">
                <label htmlFor="planning-progress">Quitação do imóvel · {percentage.toFixed(1)}%</label>
                <progress id="planning-progress" className="h-2 w-full accent-app-accent" value={percentage} max={100} />
                <p>{pending.length} pagamentos pendentes
                  {pending.length > 0 && ` · Último vencimento cadastrado em ${formatDateToBR(pending.at(-1)?.transaction.dueDate)}`}</p>
              </div>}
              <div className="mt-5 grid gap-5 lg:grid-cols-2">
                <AmountBars title="Pagamentos por mês" entries={paymentsByMonth} />
                {!property && <AmountBars title="Despesas cadastradas por categoria" entries={costsByCategory} />}
              </div>
              {plan.members.length > 1 && <div className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
                {plan.members.map(member => {
                  const contribution = paid.filter(({ transaction: tx }) => (tx.paidByUserId || tx.userId) === member.id)
                    .reduce((total, item) => total + item.transaction.amountCents, 0);
                  const commitment = pending.reduce((total, { transaction: tx }) => {
                    const ownerShare = Math.round(tx.amountCents * (tx.splitType === 'custom' ? (tx.splitUserPercent ?? 50) : 50) / 100);
                    return total + (tx.userId === member.id ? ownerShare : tx.amountCents - ownerShare);
                  }, 0);
                  return <p key={member.id}><strong>{member.name}</strong><br />Pago {money(contribution)} · Parte a vencer {money(commitment)}</p>;
                })}
              </div>}
            </>}
          </article>

          {plan.type !== 'business' && (
            <article className={`${card} grid gap-4`}>
              <h3 className="font-extrabold">{property ? 'Compromissos do imóvel' : 'Movimentações do projeto'}</h3>
              <form key={plan.id + revision} onSubmit={submitCommitment}>
                <fieldset disabled={busy} className={grid}>
                  <Field label="Descrição"><input className={control} name="description" required maxLength={185} /></Field>
                  {property ? <Field label="Modalidade"><select className={control} name="kind">
                    {Object.entries(PROPERTY_COSTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select></Field> : <Field label="Tipo"><select className={control} name="type" value={commitmentType}
                    onChange={event => setCommitmentType(event.target.value as typeof commitmentType)}><option value="expense">Despesa</option><option value="income">Receita</option></select></Field>}
                  <Field label="Valor por pagamento"><MoneyInput name="amountCents" required /></Field>
                  <Field label="Primeiro vencimento"><input className={control} name="dueDate" type="date" required /></Field>
                  <Field label="Quantidade"><input className={control} name="count" type="number" min="1" max="360" defaultValue="1" required /></Field>
                  <Field label="Intervalo"><select className={control} name="interval"><option value="1">Mensal</option><option value="12">Anual</option></select></Field>
                  <Field label="Conta"><select className={control} name="accountId"><option value="">Sem conta vinculada</option>
                    {accounts.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
                  </select></Field>
                  <Field label="Categoria"><select className={control} name="categoryId"><option value="">Geral</option>
                    {categories.filter(category => category.type === (property ? 'expense' : commitmentType)).map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
                  </select></Field>
                  {plan.members.length > 1 && <>
                    <Field label="Responsável"><select className={control} name="paidByUserId" defaultValue={userId}>
                      {plan.members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
                    </select></Field>
                    <Field label="Sua parte (%)"><input className={control} name="splitUserPercent" type="number" min="0" max="100" step="0.01" defaultValue="50" /></Field>
                  </>}
                  <Field label="Observações"><input className={control} name="notes" maxLength={500} /></Field>
                  <div className="self-end"><button className={primary}>Adicionar compromisso</button></div>
                </fieldset>
              </form>

              {!available && <div><button className={secondary} disabled={busy} onClick={() => void loadExisting()}>Vincular lançamento existente</button></div>}
              {available && (available.length > 0 ? <form onSubmit={submitCommitment} className={grid}>
                <Field label="Lançamento existente"><select className={control} name="transactionId" required>
                  {available.map(tx => <option key={tx.id} value={tx.id}>{formatDateToBR(tx.dueDate)} · {tx.description} · {money(tx.amountCents)}</option>)}
                </select></Field>
                {property && <Field label="Modalidade"><select className={control} name="kind">
                  {Object.entries(PROPERTY_COSTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select></Field>}
                <div className="flex items-end gap-2"><button className={primary} disabled={busy}>Vincular</button>
                  <button type="button" className={secondary} onClick={() => setAvailable(null)}>Fechar</button></div>
              </form> : <p className="text-sm">Nenhum lançamento disponível para vínculo.</p>)}

              {commitments.length > 0 && <div className="max-h-[32rem] divide-y divide-slate-200 overflow-y-auto dark:divide-slate-800">
                {commitments.map(({ transaction: tx, kind }) => (
                  <div key={tx.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                    <div className="min-w-0">
                      <p className="break-words font-bold">{tx.description}</p>
                      <p>{formatDateToBR(tx.dueDate)} · {PROPERTY_COSTS[kind as keyof typeof PROPERTY_COSTS] ?? (tx.type === 'income' ? 'Receita' : 'Despesa')}
                        {tx.paymentDate && ` · Baixa em ${formatDateToBR(tx.paymentDate)}`}</p>
                      {tx.notes && <p className="break-words">{tx.notes}</p>}
                    </div>
                    <strong>{money(tx.amountCents)}</strong>
                    <button type="button" className={secondary} disabled={busy} onClick={() => void save(
                      `${plan.id}/commitments/${tx.id}`, { completed: tx.status === 'pending' }, 'PUT', true,
                    )}>{tx.status === 'pending' ? 'Dar baixa' : 'Reabrir'}</button>
                  </div>
                ))}
              </div>}
            </article>
          )}

          {plan.type === 'wedding' && (
            <article className={`${card} grid gap-4`}>
              <h3 className="font-extrabold">Comparar fornecedores</h3>
              <p className="text-sm">Propostas contratadas · {money(plan.vendors.filter(item => item.status === 'contracted').reduce((total, item) => total + item.quoteCents, 0))}</p>
              {plan.vendors.length > 0 && <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead><tr>{['Fornecedor', 'Proposta', 'Serviços e condições', 'Avaliação'].map(label => <th key={label} className="p-2">{label}</th>)}</tr></thead>
                  <tbody>{plan.vendors.map(item => <tr key={item.id} className="border-t border-slate-200 align-top dark:border-slate-800">
                    <td className="p-2"><button className="font-bold underline" disabled={busy} onClick={() => setVendor(item)}>{item.name}</button><br />{item.category}<br />{item.contact}{item.address && <><br />{item.address}</>}{item.instagram && <><br />{item.instagram}</>}</td>
                    <td className="p-2">{money(item.quoteCents)}<br />{VENDOR_STATES[item.status]}
                      {Boolean(item.depositCents) && <p>Entrada {money(item.depositCents)}</p>}
                      {item.validUntil && <p>Até {formatDateToBR(item.validUntil)}</p>}</td>
                    <td className="p-2">{item.details}<br />{item.capacity}<br />{item.terms}</td>
                    <td className="p-2">{item.notes}{item.website && <p><a className="underline" href={item.website} target="_blank" rel="noreferrer">Site</a></p>}{item.photoUrl && <p><a className="underline" href={item.photoUrl} target="_blank" rel="noreferrer">Fotos</a></p>}</td>
                  </tr>)}</tbody>
                </table>
              </div>}
              <form key={(vendor?.id ?? 'new') + revision} onSubmit={submitVendor}>
                <fieldset disabled={busy} className={grid}>
                  <Field label="Nome do fornecedor"><input className={control} name="name" defaultValue={vendor?.name} maxLength={100} required /></Field>
                  <Field label="Categoria"><input className={control} name="category" defaultValue={vendor?.category} maxLength={100} placeholder="Salão, buffet, fotografia…" /></Field>
                  <Field label="Orçamento recebido"><MoneyInput name="quoteCents" amount={vendor?.quoteCents} /></Field>
                  <Field label="Entrada"><MoneyInput name="depositCents" amount={vendor?.depositCents} /></Field>
                  <Field label="Validade da proposta"><input className={control} name="validUntil" type="date" defaultValue={vendor?.validUntil} /></Field>
                  <Field label="Status"><select className={control} name="status" defaultValue={vendor?.status}>
                    {Object.entries(VENDOR_STATES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select></Field>
                  {([
                    ['details', 'Serviços inclusos'], ['capacity', 'Capacidade'], ['terms', 'Condições de pagamento'],
                    ['contact', 'Contato'], ['address', 'Endereço'], ['instagram', 'Instagram'],
                    ['website', 'Site HTTPS'], ['photoUrl', 'Link de fotos HTTPS'], ['notes', 'Avaliação, vantagens e desvantagens'],
                  ] as const).map(([key, label]) => <Field key={key} label={label}>
                    <input className={control} name={key} defaultValue={vendor?.[key]} maxLength={key === 'website' || key === 'photoUrl' ? 1500 : 500} />
                  </Field>)}
                  <div className="flex items-end gap-2"><button className={primary}>{vendor ? 'Atualizar fornecedor' : 'Adicionar fornecedor'}</button>
                    {vendor && <button type="button" className={secondary} onClick={() => setVendor(null)}>Cancelar</button>}</div>
                </fieldset>
              </form>
            </article>
          )}

          {plan.type === 'business' && (() => {
            const businessEntries = plan.businessEntries.filter(item =>
              (!period || (item.paymentDate || item.dueDate).startsWith(period)) && (!businessCategory || item.category === businessCategory));
            const sum = (type: 'income' | 'expense', paid: boolean) => businessEntries
              .filter(item => item.type === type && Boolean(item.paymentDate) === paid)
              .reduce((total, item) => total + item.amountCents, 0);
            return <article className={`${card} grid gap-4`}>
              <h3 className="font-extrabold">Caixa da empresa</h3>
              <p className="text-sm">Controle gerencial. A escrituração fiscal tem procedimentos próprios.</p>
              <div className={grid}>
                <Field label="Mês"><input className={control} type="month" value={period} onChange={event => setPeriod(event.target.value)} /></Field>
                <Field label="Categoria"><select className={control} value={businessCategory} onChange={event => setBusinessCategory(event.target.value)}>
                  <option value="">Todas</option>{[...new Set(plan.businessEntries.map(item => item.category))].sort().map(item => <option key={item}>{item}</option>)}
                </select></Field>
              </div>
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  ['Recebido', sum('income', true)], ['Pago', sum('expense', true)],
                  ['Resultado', sum('income', true) - sum('expense', true)],
                  ['A receber', sum('income', false)], ['A pagar', sum('expense', false)],
                ].map(([label, amount]) => <div key={label} className="rounded-xl bg-slate-50 p-3 dark:bg-slate-900"><dt className="text-xs">{label}</dt><dd className="font-bold">{money(Number(amount))}</dd></div>)}
              </dl>
              <div className="grid gap-4 sm:grid-cols-2">
                <AmountBars title="Despesas pagas por categoria" entries={totalsBy(
                  businessEntries.filter(item => item.paymentDate && item.type === 'expense'), item => item.category, item => item.amountCents,
                )} />
                <AmountBars title="Recebimentos por mês" entries={totalsBy(
                  businessEntries.filter(item => item.paymentDate && item.type === 'income')
                    .sort((a, b) => a.paymentDate.localeCompare(b.paymentDate)),
                  item => formatMonthName(item.paymentDate.slice(0, 7)), item => item.amountCents,
                )} />
              </div>
              <form key={plan.id + revision} onSubmit={submitBusiness}>
                <fieldset className={grid} disabled={busy}>
                  <Field label="Descrição"><input className={control} name="description" required maxLength={200} /></Field>
                  <Field label="Categoria"><input className={control} name="category" placeholder="Vendas, serviços, aluguel…" required maxLength={100} /></Field>
                  <Field label="Tipo"><select className={control} name="type"><option value="income">Receita</option><option value="expense">Despesa</option></select></Field>
                  <Field label="Valor"><MoneyInput name="amountCents" required /></Field>
                  <Field label="Vencimento"><input className={control} name="dueDate" type="date" required /></Field>
                  <Field label="Data da baixa"><input className={control} name="paymentDate" type="date" /></Field>
                  <div><button className={primary}>Registrar movimentação</button></div>
                </fieldset>
              </form>
              {[...businessEntries].sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map(item => (
                <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 text-sm dark:border-slate-800">
                  <div><strong>{item.description}</strong><p>{item.category} · {formatDateToBR(item.dueDate)}
                    {item.paymentDate && ` · Baixa em ${formatDateToBR(item.paymentDate)}`}</p></div>
                  <strong>{item.type === 'expense' ? '−' : '+'}{money(item.amountCents)}</strong>
                  <button className={secondary} disabled={busy} onClick={() => void save(`${plan.id}/business/${item.id}`, {
                    ...item, paymentDate: item.paymentDate ? '' : getTodayDateString(),
                  })}>{item.paymentDate ? 'Reabrir' : 'Dar baixa'}</button>
                </div>
              ))}
            </article>;
          })()}
        </>
      )}
    </section>
  );
}
