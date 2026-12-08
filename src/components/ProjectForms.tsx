import { cloneElement, useEffect, useId, useRef, useState, type FormEvent, type ReactElement, type ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { apiRequest } from '../services/api';
import { formatCentsToBRL as brl } from '../utils/currency';
import type { Category, FinancialAccount, Transaction } from '../types/finance';
import { PLAN_TYPES, planningDate } from '../types/planning';
import {
  PROJECT_FREQUENCIES, PROJECT_ICONS, PROJECT_METHODS, PROJECT_STATES,
  type ProjectExpenseView, type ProjectInstallmentPlan, type ProjectOptions, type ProjectView,
} from '../types/projects';
import { CurrencyInput } from './CurrencyInput';
import { comparatorCard as card, comparatorControl as control, comparatorPrimary as primary,
  comparatorSecondary as secondary } from './comparatorStyles';

export const readableDate = (date: string) => date ? date.split('-').reverse().join('/') : 'A definir';

export function ProjectField({ label, children }: { label: string; children: ReactElement<{ id?: string }> }) {
  const id = useId();
  return <div className="grid min-w-0 content-start gap-1 text-sm font-semibold">
    <label htmlFor={id}>{label}</label>{cloneElement(children, { id })}
  </div>;
}

function Money({ value, set, id }: { value: number; set: (value: number) => void; id?: string }) {
  return <CurrencyInput id={id} valueCents={value} onChangeCents={set} className={control} />;
}

function selectOptions(items: Record<string, string>) {
  return Object.entries(items).map(([id, label]) => <option key={id} value={id}>{label}</option>);
}

type FormProps = { busy: boolean; onClose: () => void; onSave: (payload: object) => Promise<boolean> };

function Form({ heading, children, busy, onClose, onSubmit, caption = 'Salvar' }: {
  heading: string; children: ReactNode; busy: boolean; onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void; caption?: string;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => { headingRef.current?.focus(); }, []);
  return <form onSubmit={onSubmit} className={card}>
    <h3 ref={headingRef} tabIndex={-1} className="mb-4 text-base font-extrabold">{heading}</h3>
    <fieldset disabled={busy} className="grid min-w-0 gap-4">
      {children}
      <div className="flex flex-wrap gap-2">
        <button className={primary} type="submit">{busy ? 'Salvando…' : caption}</button>
        <button className={secondary} type="button" onClick={onClose}>Cancelar</button>
      </div>
    </fieldset>
  </form>;
}

export function ProjectForm({ project, options, userId, busy, onClose, onSave }: FormProps & {
  project?: ProjectView; options: ProjectOptions; userId: string;
}) {
  const [budget, setBudget] = useState(project?.summary.plannedCents ?? 0);
  const [custom, setCustom] = useState(project?.firstShareCents != null);
  const [share, setShare] = useState(project?.firstShareCents ?? Math.round(budget / 2));
  const [type, setType] = useState(project?.type ?? 'personal');
  const [icon, setIcon] = useState(project?.icon ?? 'goal');
  const [error, setError] = useState('');
  const shared = options.members.length > 1;
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const responsibleIds = data.getAll('responsibleIds');
    if (!responsibleIds.length || (custom && share > budget)) {
      setError(!responsibleIds.length ? 'Selecione pelo menos um responsável.' : 'A divisão precisa caber no orçamento.');
      return;
    }
    setError('');
    void onSave({ ...Object.fromEntries(data), type, icon, responsibleIds, budgetCents: budget,
      firstShareCents: shared && custom ? share : null, create: !project });
  }
  return <Form heading={project ? 'Editar projeto' : 'Novo projeto'} onSubmit={save} busy={busy} onClose={onClose}>
    <div className="grid gap-3 sm:grid-cols-2">
      <ProjectField label="Nome do projeto"><input required name="name" className={control} maxLength={100} defaultValue={project?.name} /></ProjectField>
      <ProjectField label="Categoria"><select value={type} disabled={project?.legacy} className={control}
        onChange={event => {
          const value = event.target.value as ProjectView['type'];
          setType(value);
          const suggested: Partial<Record<ProjectView['type'], ProjectView['icon']>> = { wedding: 'wedding', trip: 'travel', renovation: 'tools', construction: 'home' };
          setIcon(suggested[value] ?? 'goal');
        }}>
        {selectOptions(Object.fromEntries(Object.entries(PLAN_TYPES).filter(([id]) => id !== 'property')))}
      </select></ProjectField>
      <ProjectField label="Orçamento planejado"><Money value={budget} set={setBudget} /></ProjectField>
      <ProjectField label="Status"><select name="status" className={control} defaultValue={project?.status}>{selectOptions(PROJECT_STATES)}</select></ProjectField>
      <ProjectField label="Data de início"><input type="date" name="startDate" className={control} required={!project || !!project.startDate} defaultValue={project ? project.startDate : options.today} /></ProjectField>
      <ProjectField label="Previsão de conclusão"><input type="date" name="endDate" className={control} required={!project || !!project.endDate} defaultValue={project?.endDate} /></ProjectField>
      <ProjectField label="Ícone"><select className={control} value={icon} onChange={e => setIcon(e.target.value as typeof icon)}>{selectOptions(PROJECT_ICONS)}</select></ProjectField>
      <ProjectField label="URL da imagem (opcional)"><input name="coverUrl" type="url" className={control} defaultValue={project?.coverUrl} placeholder="https://" /></ProjectField>
    </div>
    <ProjectField label="Descrição (opcional)"><textarea name="description" className={control} rows={3} maxLength={2000} defaultValue={project?.description} /></ProjectField>
    <fieldset className="grid min-w-0 gap-2">
      <legend className="mb-1 text-sm font-bold">Responsáveis · {shared ? 'Nosso espaço' : 'Meu espaço'}</legend>
      {options.members.map(member => <label key={member.id} className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="responsibleIds" value={member.id} defaultChecked={(project?.responsibleIds ?? [userId]).includes(member.id)} />{member.name}
      </label>)}
    </fieldset>
    {shared && <div className="grid gap-2 rounded-xl bg-app-canvas p-3">
      <ProjectField label="Divisão do orçamento"><select className={control} value={custom ? 'custom' : 'equal'}
        onChange={e => setCustom(e.target.value === 'custom')}>
        <option value="equal">50/50</option><option value="custom">Valores personalizados</option>
      </select></ProjectField>
      {custom && <>
        <ProjectField label={'Responsabilidade de ' + options.members[0].name}><Money value={share} set={setShare} /></ProjectField>
        <p className="text-sm text-app-muted">{options.members[1].name} fica responsável por {brl(Math.max(0, budget - share))}.</p>
      </>}
    </div>}
    {error && <p role="alert" className="text-sm text-app-negative">{error}</p>}
  </Form>;
}

export function ExpenseForm({ expense, categories, today, busy, onClose, onSave }: FormProps & {
  expense?: ProjectExpenseView; categories: Category[]; today: string;
}) {
  const [amount, setAmount] = useState(expense?.amountCents ?? 0);
  const [contracted, setContracted] = useState(!!expense?.contractedDate);
  const [error, setError] = useState('');
  const choices = categories.filter(category => category.type === 'expense');
  return <Form heading={expense ? 'Editar despesa' : 'Nova despesa'} busy={busy} onClose={onClose} onSubmit={event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (!amount) { setError('Informe o valor da despesa.'); return; }
    void onSave({ ...Object.fromEntries(data), contractedDate: data.get('contractedDate') ?? '', amountCents: amount, create: !expense });
  }}>
    <div className="grid gap-3 sm:grid-cols-2">
      <ProjectField label="Descrição"><input name="description" required className={control} maxLength={180} defaultValue={expense?.description} /></ProjectField>
      <ProjectField label="Valor total"><Money value={amount} set={setAmount} /></ProjectField>
      <ProjectField label="Categoria"><select name="categoryId" className={control} defaultValue={expense?.categoryId ?? ''}>
        <option value="">Sem categoria</option>
        {expense?.categoryId && !choices.some(item => item.id === expense.categoryId) && <option value={expense.categoryId}>Categoria atual</option>}
        {choices.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></ProjectField>
      <ProjectField label="Fornecedor (opcional)"><input name="vendor" className={control} maxLength={160} defaultValue={expense?.vendor} /></ProjectField>
      <ProjectField label="Forma de pagamento"><select name="method" className={control} defaultValue={expense?.method}>{selectOptions(PROJECT_METHODS)}</select></ProjectField>
      <ProjectField label="Frequência de pagamento"><select name="frequency" className={control} defaultValue={expense?.frequency}>{selectOptions(PROJECT_FREQUENCIES)}</select></ProjectField>
      <ProjectField label="Situação"><select className={control} value={contracted ? 'yes' : 'no'}
        onChange={e => setContracted(e.target.value === 'yes')}>
        <option value="no">Planejada</option><option value="yes">Contratada</option>
      </select></ProjectField>
      {contracted && <ProjectField label="Data da contratação"><input name="contractedDate" type="date" max={today} required
        className={control} defaultValue={expense?.contractedDate || today} /></ProjectField>}
    </div>
    {contracted && <p className="text-sm text-app-muted">Você pode adicionar as parcelas ou vincular lançamentos depois de salvar.</p>}
    {error && <p role="alert" className="text-sm text-app-negative">{error}</p>}
  </Form>;
}

export function InstallmentTermsForm({ expense, term, busy, onClose, onSave }: FormProps & {
  expense: ProjectExpenseView; term?: ProjectInstallmentPlan;
}) {
  const available = expense.freeToScheduleCents + (term?.amountCents ?? 0);
  const [amount, setAmount] = useState(term?.amountCents ?? available);
  const [error, setError] = useState('');
  return <Form heading={term ? 'Editar lote previsto' : 'Planejar sem vencimentos'} busy={busy} onClose={onClose} onSubmit={e => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const count = Number(data.get('count'));
    if (amount < count || amount > available || Boolean(data.get('firstMonth')) !== Boolean(data.get('lastMonth'))) {
      setError('Confira o valor do lote e preencha os dois meses ou deixe ambos em branco.');
      return;
    }
    void onSave({ ...Object.fromEntries(data), amountCents: amount, count, create: !term });
  }}>
    <p className="text-sm text-app-muted">O lote fica no projeto. As contas a pagar aparecem quando os vencimentos são confirmados.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <ProjectField label="Nome do lote"><input name="name" className={control} required maxLength={100} defaultValue={term?.name} /></ProjectField>
      <ProjectField label="Valor do lote"><Money value={amount} set={setAmount} /></ProjectField>
      <ProjectField label="Quantidade prevista"><input name="count" type="number" min={1} max={360} required className={control} defaultValue={term?.count ?? 1} /></ProjectField>
      <div />
      <ProjectField label="Primeiro mês (opcional)"><input name="firstMonth" type="month" className={control} defaultValue={term?.firstMonth} /></ProjectField>
      <ProjectField label="Último mês (opcional)"><input name="lastMonth" type="month" className={control} defaultValue={term?.lastMonth} /></ProjectField>
    </div>
    {error && <p role="alert" className="text-sm text-app-negative">{error}</p>}
  </Form>;
}

type Installment = { amountCents: number; dueDate: string };

export function InstallmentForm({ expense, term, busy, onClose, onSave }: FormProps & {
  expense: ProjectExpenseView; term?: ProjectInstallmentPlan;
}) {
  const available = term?.amountCents ?? expense.freeToScheduleCents;
  const [total, setTotal] = useState(available);
  const [period, setPeriod] = useState(term ? 'custom' : expense.frequency === 'annual' ? 'annual' : expense.frequency === 'monthly' ? 'monthly' : 'custom');
  const [quantity, setQuantity] = useState(term?.count ?? 1);
  const [firstDate, setFirstDate] = useState('');
  const [rows, setRows] = useState<Installment[]>([]);
  const [error, setError] = useState('');
  const remaining = available - rows.reduce((sum, row) => sum + row.amountCents, 0);
  function generate() {
    if (quantity < 1 || quantity > 360 || !Number.isInteger(quantity) || total < quantity || total > available ||
      (period !== 'custom' && !firstDate)) {
      setError('Confira o valor do lote, a quantidade e a primeira data.'); return;
    }
    const base = Math.floor(total / quantity);
    const leftover = total % quantity;
    setRows(Array.from({ length: quantity }, (_, index) => ({
      amountCents: base + (index < leftover ? 1 : 0),
      dueDate: period === 'custom' ? '' : planningDate(firstDate, index * (period === 'annual' ? 12 : 1)),
    })));
    setError('');
  }
  return <Form heading="Agendar parcelas" busy={busy} onClose={onClose} caption="Salvar parcelas" onSubmit={e => {
    e.preventDefault();
    if (!rows.length || rows.some(row => !row.dueDate || row.amountCents <= 0) || remaining < 0) {
      setError('Confirme o valor e o vencimento de cada parcela dentro do saldo disponível.'); return;
    }
    if (term && (remaining !== 0 || rows.length !== term.count)) {
      setError('Confirme a quantidade e o valor total do lote planejado.'); return;
    }
    void onSave({ installments: rows, termId: term?.id });
  }}>
    <p className="text-sm text-app-muted">{term ? term.name + ' · ' + brl(available) : 'Valor disponível de ' + brl(available)}.
      Informe as datas confirmadas para levar as parcelas ao calendário financeiro.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      {term ? <p className="text-sm font-semibold">Total do lote · {brl(total)}</p> :
        <ProjectField label="Valor deste lote"><Money value={total} set={setTotal} /></ProjectField>}
      <ProjectField label="Quantidade de parcelas"><input type="number" min={1} max={360} readOnly={!!term} value={quantity} className={control}
        onChange={e => setQuantity(Number(e.target.value))} /></ProjectField>
      <ProjectField label="Frequência das parcelas"><select className={control} value={period} onChange={e => setPeriod(e.target.value)}>
        <option value="custom">Datas específicas</option><option value="monthly">Mensal</option><option value="annual">Anual</option>
      </select></ProjectField>
      {period !== 'custom' && <ProjectField label="Primeiro vencimento"><input type="date" value={firstDate} className={control} onChange={e => setFirstDate(e.target.value)} /></ProjectField>}
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={secondary} onClick={generate}>{rows.length ? 'Refazer lista' : 'Montar lista'}</button>
      {rows.length > 0 && <span className="text-sm text-app-muted">Saldo após este lote de {brl(remaining)}</span>}
    </div>
    {rows.length > 0 && <div className="grid max-h-[24rem] gap-2 overflow-y-auto pr-1">
      {rows.map((row, index) => <div key={index} className="grid gap-2 rounded-xl bg-app-canvas p-3 sm:grid-cols-[1fr_1fr_auto]">
        <ProjectField label={'Vencimento ' + (index + 1)}><input type="date" required value={row.dueDate}
          className={control} onChange={e => setRows(items => items.map((item, i) => i === index ? { ...item, dueDate: e.target.value } : item))} /></ProjectField>
        <ProjectField label={'Valor ' + (index + 1)}><Money value={row.amountCents}
          set={value => setRows(items => items.map((item, i) => i === index ? { ...item, amountCents: value } : item))} /></ProjectField>
        <button type="button" disabled={!!term} className={secondary + ' self-end'} aria-label={'Remover parcela ' + (index + 1)}
          onClick={() => setRows(items => items.filter((_, i) => i !== index))}><Trash2 size={16} /></button>
      </div>)}
    </div>}
    {error && <p role="alert" className="text-sm text-app-negative">{error}</p>}
  </Form>;
}

export function LinkExpenseForm({ endpoint, projectId, expense, busy, onClose, onSave }: FormProps & {
  endpoint: string; projectId: string; expense: ProjectExpenseView;
}) {
  const [search, setSearch] = useState('');
  const [transactions, setTransactions] = useState<Transaction[] | null>(null);
  const [selected, setSelected] = useState<Transaction[]>([]);
  const [error, setError] = useState('');
  const sum = selected.reduce((total, tx) => total + tx.amountCents, 0);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void apiRequest<ProjectOptions>(endpoint + '&transactions=true&projectId=' + projectId + '&search=' + encodeURIComponent(search), { signal: controller.signal })
        .then(result => setTransactions(result.transactions))
        .catch((reason: Error) => { if (!controller.signal.aborted) setError(reason.message); });
    }, 150);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [endpoint, projectId, search]);
  return <Form heading="Vincular lançamentos existentes" busy={busy} onClose={onClose} caption="Vincular selecionados"
    onSubmit={e => {
      e.preventDefault();
      if (!selected.length || sum > expense.freeToScheduleCents) { setError('Selecione lançamentos dentro do saldo disponível.'); return; }
      void onSave({ transactionIds: selected.map(tx => tx.id) });
    }}>
    <p className="text-sm text-app-muted">A vinculação usa o lançamento existente. Saldo disponível de {brl(expense.freeToScheduleCents)}.</p>
    <ProjectField label="Buscar pela descrição"><input type="search" value={search} className={control}
      onChange={e => { setSearch(e.target.value); setTransactions(null); setError(''); }} /></ProjectField>
    <div className="grid max-h-72 gap-2 overflow-y-auto">
      {transactions?.map(tx => <label key={tx.id} className="flex items-start gap-2 rounded-xl bg-app-canvas px-3 py-2 text-sm">
        <input type="checkbox" className="mt-1" checked={selected.some(item => item.id === tx.id)}
          onChange={e => setSelected(items => e.target.checked ? [...items, tx] : items.filter(item => item.id !== tx.id))} />
        <span className="min-w-0 break-words">{tx.description}<span className="block text-app-muted">
          {brl(tx.amountCents)} · {readableDate(tx.dueDate)} · {tx.status === 'paid' ? 'Paga' : 'Pendente'}
        </span></span>
      </label>)}
      {!transactions && !error && <span role="status" className="text-sm">Buscando lançamentos…</span>}
      {transactions?.length === 0 && <span className="text-sm text-app-muted">Nenhuma despesa disponível para vincular.</span>}
    </div>
    {selected.length > 0 && <p className="text-sm font-bold">Selecionados {selected.length} · {brl(sum)}</p>}
    {error && <p role="alert" className="text-sm text-app-negative">{error}</p>}
  </Form>;
}

export function ScheduleEditForm({ transaction, busy, onClose, onSave }: FormProps & { transaction: Transaction }) {
  const [amount, setAmount] = useState(transaction.amountCents);
  return <Form heading="Editar parcela" busy={busy} onClose={onClose} onSubmit={e => {
    e.preventDefault();
    void onSave({ amountCents: amount, dueDate: new FormData(e.currentTarget).get('dueDate'),
      expectedAmountCents: transaction.amountCents, expectedDueDate: transaction.dueDate });
  }}>
    <div className="grid gap-3 sm:grid-cols-2">
      <ProjectField label="Novo vencimento"><input name="dueDate" type="date" required className={control} defaultValue={transaction.dueDate} /></ProjectField>
      <ProjectField label="Valor da parcela"><Money value={amount} set={setAmount} /></ProjectField>
    </div>
  </Form>;
}

export function PaymentForm({ transactions, partialAllowed, options, accounts, userId, busy, onClose, onSave }: FormProps & {
  transactions: Transaction[]; partialAllowed: boolean; options: ProjectOptions; accounts: FinancialAccount[]; userId: string;
}) {
  const [payer, setPayer] = useState(userId);
  const [partial, setPartial] = useState(false);
  const [amount, setAmount] = useState(0);
  const requestId = useRef(crypto.randomUUID());
  const total = transactions.reduce((sum, tx) => sum + tx.amountCents, 0);
  return <Form heading={transactions.length > 1 ? 'Quitar parcelas agendadas' : 'Registrar pagamento'}
    caption="Confirmar pagamento" busy={busy} onClose={onClose} onSubmit={e => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      void onSave({ ...Object.fromEntries(data), paidByUserId: payer, transactionIds: transactions.map(tx => tx.id),
        amountCents: partial ? amount : undefined, requestId: requestId.current, expectedAmountCents: total });
    }}>
    <p className="text-sm font-semibold">{transactions.length === 1 ? transactions[0].description : transactions.length + ' parcelas'} · {brl(total)}</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <ProjectField label="Data do pagamento"><input name="paymentDate" type="date" className={control} required
        defaultValue={options.today} max={options.today} /></ProjectField>
      {options.members.length > 1 && <ProjectField label="Quem pagou?"><select className={control} value={payer} onChange={e => setPayer(e.target.value)}>
        {options.members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
      </select></ProjectField>}
      {payer === userId && <ProjectField label="Conta financeira (opcional)"><select name="accountId" className={control}>
        <option value="">Manter a conta já vinculada, se houver</option>
        {accounts.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
      </select></ProjectField>}
      {partialAllowed && transactions.length === 1 && total > 1 && <ProjectField label="Valor do pagamento">
        <select className={control} value={partial ? 'partial' : 'full'} onChange={e => setPartial(e.target.value === 'partial')}>
          <option value="full">Integral</option><option value="partial">Parcial</option>
        </select>
      </ProjectField>}
      {partial && <ProjectField label="Valor pago agora"><Money value={amount} set={setAmount} /></ProjectField>}
    </div>
    {partial && <p className="text-sm text-app-muted">O saldo restante mantém o vencimento original.</p>}
  </Form>;
}

export function SavingsForm({ project, options, busy, onClose, onSave }: FormProps & {
  project: ProjectView; options: ProjectOptions;
}) {
  const [custom, setCustom] = useState(project.savingsGoalOverride !== null);
  const [goal, setGoal] = useState(project.savingsGoalOverride ?? project.summary.plannedCents);
  return <Form heading="Organizar reserva" busy={busy} onClose={onClose} onSubmit={e => {
    e.preventDefault();
    void onSave({ savingsGoalCents: custom ? goal : null, savingsIds: new FormData(e.currentTarget).getAll('savingsIds') });
  }}>
    <ProjectField label="Meta de economia"><select className={control} value={custom ? 'custom' : 'budget'}
      onChange={e => setCustom(e.target.value === 'custom')}>
      <option value="budget">Usar o orçamento do projeto</option><option value="custom">Definir outro valor</option>
    </select></ProjectField>
    {custom && <ProjectField label="Valor da meta"><Money value={goal} set={setGoal} /></ProjectField>}
    <fieldset className="grid min-w-0 gap-2">
      <legend className="mb-1 text-sm font-bold">Caixinhas deste espaço</legend>
      {options.caixinhas.map(item => <label key={item.id} className="flex items-center gap-2 break-words rounded-xl bg-app-canvas p-3 text-sm">
        <input type="checkbox" name="savingsIds" value={item.id} defaultChecked={project.savingsIds.includes(item.id)} />
        <span className="min-w-0">{item.name} · {brl(item.currentBalanceCents)}</span>
      </label>)}
      {options.caixinhas.length === 0 && <p className="text-sm text-app-muted">Sem caixinhas disponíveis. Crie uma em Caixinhas &amp; Simulador.</p>}
    </fieldset>
  </Form>;
}
