import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowUpRight, CalendarDays, CircleHelp, FolderKanban, Heart, House, Plane, Plus, Target, Wrench } from 'lucide-react';
import { apiRequest } from '../services/api';
import { formatCentsToBRL as brl } from '../utils/currency';
import type { Category, FinancialAccount, Transaction, ViewSpaceMode } from '../types/finance';
import { PLAN_TYPES } from '../types/planning';
import { PROJECT_FREQUENCIES, PROJECT_METHODS, PROJECT_STATES,
  type ProjectCard, type ProjectExpenseView, type ProjectInstallmentPlan, type ProjectOptions, type ProjectView } from '../types/projects';
import { comparatorCard as card, comparatorPrimary as primary, comparatorSecondary as secondary } from './comparatorStyles';
import { ExpenseForm, InstallmentForm, InstallmentTermsForm, LinkExpenseForm, PaymentForm, ProjectForm, SavingsForm, ScheduleEditForm, readableDate } from './ProjectForms';

const icons = { goal: Target, wedding: Heart, travel: Plane, home: House, tools: Wrench };
const tabs = { overview: 'Visão geral', expenses: 'Despesas', calendar: 'Agenda', savings: 'Reserva' } as const;
type Tab = keyof typeof tabs;
type Editor =
  | { kind: 'new'; id: string }
  | { kind: 'project' | 'savings' | 'delete' }
  | { kind: 'expense'; id: string; expense?: ProjectExpenseView }
  | { kind: 'schedule'; expense: ProjectExpenseView; term?: ProjectInstallmentPlan }
  | { kind: 'link' | 'deleteExpense'; expense: ProjectExpenseView }
  | { kind: 'terms' | 'deleteTerms'; expense: ProjectExpenseView; term?: ProjectInstallmentPlan; termsId: string }
  | { kind: 'editInstallment' | 'cancelInstallment'; expense: ProjectExpenseView; transaction: Transaction }
  | { kind: 'payment'; transactions: Transaction[]; partialAllowed: boolean };

function ProjectIcon({ project }: { project: ProjectCard }) {
  const Icon = icons[project.icon];
  return <span className="relative flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-app-highlight text-app-accent">
    <Icon size={22} aria-hidden="true" />
    {project.coverUrl && <img src={project.coverUrl} alt="" referrerPolicy="no-referrer"
      className="absolute inset-0 size-full object-cover" onError={e => { e.currentTarget.hidden = true; }} />}
  </span>;
}

function Progress({ title, value, total }: { title: string; value: number; total: number }) {
  const percent = total ? Math.round(value * 100 / total) : 0;
  return <div className="grid gap-1.5">
    <div className="flex justify-between gap-2 text-xs font-semibold text-app-muted"><span>{title}</span><span>{percent}%</span></div>
    <progress aria-label={title} max={100} value={Math.min(100, percent)}
      className="h-2 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-app-highlight [&::-webkit-progress-value]:bg-app-accent [&::-moz-progress-bar]:bg-app-accent" />
  </div>;
}

function Metric({ label, value, color = '' }: { label: string; value: string; color?: string }) {
  return <div className="min-w-0 rounded-xl bg-app-canvas p-3">
    <dt className="text-xs font-semibold text-app-muted">{label}</dt>
    <dd className={'mt-1 break-words text-sm font-extrabold sm:text-base ' + color}>{value}</dd>
  </div>;
}

function MonthlyBars({ entries, empty }: { entries: { month: string; amountCents: number }[]; empty: string }) {
  const months = entries.slice(-12).reverse();
  const max = Math.max(1, ...months.map(item => item.amountCents));
  if (months.length === 0) return <p className="text-sm text-app-muted">{empty}</p>;
  return <ul className="grid gap-2">{months.map(item => <li className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-2 text-xs sm:text-sm" key={item.month}>
    <span className="text-app-muted">{monthLabel(item.month)}</span>
    <span aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-app-highlight">
      <span className="block h-full rounded-full bg-app-accent" style={{ width: 100 * item.amountCents / max + '%' }} />
    </span>
    <strong>{brl(item.amountCents)}</strong>
  </li>)}</ul>;
}

function Overview({ project, members }: { project: ProjectView; members: ProjectOptions['members'] }) {
  const summary = project.summary;
  const payments = new Map<string, number>();
  for (const tx of [...project.legacyTransactions, ...project.expenses.flatMap(expense => expense.transactions)]) {
    if (tx.status !== 'paid' || !tx.paymentDate) continue;
    const month = tx.paymentDate.slice(0, 7);
    payments.set(month, (payments.get(month) ?? 0) + tx.amountCents);
  }
  const monthlyPayments = [...payments.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, amountCents]) => ({ month, amountCents }));
  return <>
    <section className={card + ' grid gap-4'}>
      <h3 className="font-extrabold">Resumo financeiro</h3>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Metric label="Valor planejado" value={brl(summary.plannedCents)} />
        <Metric label="Total contratado" value={brl(summary.contractedCents)} />
        <Metric label="Efetivamente pago" value={brl(summary.paidCents)} color="text-app-positive" />
        <Metric label="Ainda a pagar" value={brl(summary.pendingCents)} color="text-app-warning" />
        <Metric label="Dinheiro guardado" value={brl(summary.savedCents)} />
        <Metric label="Falta guardar para a meta" value={brl(summary.savingsGapCents)} />
      </dl>
      {summary.undatedCents > 0 && <p className="text-sm text-app-muted">{brl(summary.undatedCents)} do saldo a pagar ainda está sem vencimento.</p>}
      {summary.overScheduledCents > 0 && <p className="text-sm text-app-warning" role="status">
        Os lançamentos excedem os valores contratados em {brl(summary.overScheduledCents)}. Confira as despesas vinculadas.
      </p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Progress title="Pago sobre o orçamento" value={summary.paidCents} total={summary.plannedCents} />
        <Progress title="Guardado sobre a meta" value={summary.savedCents} total={summary.savingsGoalCents} />
      </div>
    </section>
    <section className={card + ' grid gap-3'}>
      <h3 className="font-extrabold">Pagamentos por mês</h3>
      <MonthlyBars entries={monthlyPayments} empty="Os pagamentos com data registrada aparecem aqui." />
    </section>
    <section className={card + ' grid gap-3'}>
      <h3 className="font-extrabold">{members.length > 1 ? 'Responsáveis e contribuições' : 'Responsável'}</h3>
      <p className="text-sm text-app-muted">{members.filter(item => project.responsibleIds.includes(item.id)).map(item => item.name).join(', ')}</p>
      {members.length > 1 && <ul className="grid gap-2 sm:grid-cols-2">
        {project.contributions.map(item => <li key={item.id} className="min-w-0 rounded-xl bg-app-canvas p-3">
          <strong className="block break-words text-sm">{item.name}</strong>
          <dl className="mt-1 grid gap-1 text-sm">
            <div className="flex flex-wrap justify-between gap-x-2"><dt className="text-app-muted">Parte do orçamento</dt><dd>{brl(item.shareCents)}</dd></div>
            <div className="flex flex-wrap justify-between gap-x-2"><dt className="text-app-muted">Pagou</dt><dd className="font-bold text-app-positive">{brl(item.paidCents)}</dd></div>
          </dl>
        </li>)}
      </ul>}
    </section>
  </>;
}

function InstallmentRow({ transaction: tx, today, children, title, payer }: {
  transaction: Transaction; today: string; children?: ReactNode; title?: string; payer?: string;
}) {
  const overdue = tx.status === 'pending' && tx.dueDate < today;
  const paid = tx.status === 'paid';
  return <li className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl bg-app-canvas p-3">
    <div className="min-w-0">
      <p className="break-words text-sm font-bold">{title ?? brl(tx.amountCents)}</p>
      <p className="text-xs leading-relaxed text-app-muted">
        Vence {readableDate(tx.dueDate)}{paid && tx.paymentDate ? ' · Pago em ' + readableDate(tx.paymentDate) : ''}
        {paid && payer ? ' · ' + payer : ''}
      </p>
      <span className={'text-xs font-bold ' + (paid ? 'text-app-positive' : overdue ? 'text-app-negative' : 'text-app-muted')}>
        {paid ? 'Paga' : overdue ? 'Atrasada' : 'Pendente'}{title ? ' · ' + brl(tx.amountCents) : ''}
      </span>
    </div>
    {children && <div className="flex flex-wrap gap-2">{children}</div>}
  </li>;
}

function Expenses({ project, categories, options, busy, open }: {
  project: ProjectView; categories: Category[]; options: ProjectOptions; busy: boolean; open: (editor: Editor) => void;
}) {
  const expenseTotal = project.expenses.filter(item => !item.contractedDate).reduce((total, item) => total + item.amountCents, 0);
  function payment(items: Transaction[], partialAllowed: boolean) {
    open({ kind: 'payment', transactions: items, partialAllowed });
  }
  return <>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h3 className="font-extrabold">Despesas do projeto</h3>
        {expenseTotal > 0 && <p className="text-sm text-app-muted">{brl(expenseTotal)} em despesas planejadas.</p>}</div>
      <button className={primary} disabled={busy} onClick={() => open({ kind: 'expense', id: crypto.randomUUID() })}><Plus size={18} />Nova despesa</button>
    </div>
    {!project.expenses.length && !project.legacyTransactions.length && <p className={card + ' text-sm text-app-muted'}>Nenhuma despesa cadastrada.</p>}
    {project.expenses.map(expense => {
      const contracted = !!expense.contractedDate;
      const pending = expense.transactions.filter(item => item.status === 'pending');
      const category = categories.find(item => item.id === expense.categoryId)?.name;
      const metadata = [category, expense.vendor, PROJECT_METHODS[expense.method], PROJECT_FREQUENCIES[expense.frequency]].filter(Boolean);
      return <section className={card + ' grid gap-3'} key={expense.id}>
        <div className="flex flex-wrap justify-between gap-2">
          <div className="min-w-0">
            <h4 className="break-words font-extrabold">{expense.description}</h4>
            <p className="break-words text-sm text-app-muted">{metadata.join(' · ')}</p>
            <p className="text-xs font-semibold text-app-accent">{contracted ? 'Contratada em ' + readableDate(expense.contractedDate) : 'Planejada'}</p>
          </div>
          <strong>{brl(expense.amountCents)}</strong>
        </div>
        {contracted && <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Metric label="Pago" value={brl(expense.paidCents)} color="text-app-positive" />
          <Metric label="Saldo a pagar" value={brl(expense.remainingCents)} />
          <Metric label="Sem vencimento" value={brl(expense.unallocatedCents)} />
        </dl>}
        <div className="flex flex-wrap gap-2">
          <button className={secondary} disabled={busy} onClick={() => open({ kind: 'expense', expense, id: expense.id })}>Editar despesa</button>
          {expense.freeToScheduleCents > 0 && <button className={secondary} disabled={busy}
            onClick={() => open({ kind: 'terms', expense, termsId: crypto.randomUUID() })}>Planejar sem vencimentos</button>}
          {contracted && expense.freeToScheduleCents > 0 && <>
            <button className={secondary} disabled={busy} onClick={() => open({ kind: 'schedule', expense })}>Agendar parcelas</button>
            <button className={secondary} disabled={busy} onClick={() => open({ kind: 'link', expense })}>Vincular lançamento</button>
          </>}
          {pending.length > 1 && pending.length <= 360 && <button className={secondary} disabled={busy}
            onClick={() => payment(pending, false)}>Quitar agendadas</button>}
          {!expense.hasLinkedHistory && <button className={secondary} disabled={busy}
            onClick={() => open({ kind: 'deleteExpense', expense })}>Excluir despesa</button>}
        </div>
        {expense.installmentPlans.length > 0 && <ul aria-label="Lotes de parcelas" className="grid gap-2">
          {expense.installmentPlans.map(term => <li key={term.id} className="grid gap-2 rounded-xl bg-app-canvas p-3">
            <div><strong className="break-words text-sm">{term.name}</strong>
              <p className="text-xs text-app-muted">{term.count} parcelas · {brl(term.amountCents)}
                {term.firstMonth && ' · ' + monthLabel(term.firstMonth) + ' a ' + monthLabel(term.lastMonth)}
                {' · ' + (term.scheduled ? 'Agendado' : 'Vencimentos a confirmar')}</p></div>
            {!term.scheduled && <div className="flex flex-wrap gap-2">
              <button className={secondary} disabled={busy}
                onClick={() => open({ kind: 'terms', expense, term, termsId: term.id })}>Editar lote</button>
              {contracted && <button className={secondary} disabled={busy}
                onClick={() => open({ kind: 'schedule', expense, term })}>Confirmar vencimentos</button>}
              <button className={secondary} disabled={busy}
                onClick={() => open({ kind: 'deleteTerms', expense, term, termsId: term.id })}>Excluir lote</button>
            </div>}
          </li>)}
        </ul>}
        {expense.transactions.length > 0 && <details className="rounded-xl border border-app-border p-3">
          <summary className="cursor-pointer text-sm font-bold">
            Parcelas e pagamentos ({expense.transactions.length}){pending.length ? ' · ' + pending.length + ' pendentes' : ''}
          </summary>
          <ul className="mt-3 grid gap-2">{expense.transactions.map(tx => <InstallmentRow key={tx.id} transaction={tx} today={options.today}
            payer={options.members.find(item => item.id === (tx.paidByUserId ?? tx.userId))?.name}>
            {tx.status === 'pending' && <>
              <button className={secondary} disabled={busy} onClick={() => open({ kind: 'editInstallment', expense, transaction: tx })}>Editar parcela</button>
              <button className={secondary} disabled={busy} onClick={() => payment([tx], true)}>Registrar pagamento</button>
              <button className={secondary} disabled={busy} onClick={() => open({ kind: 'cancelInstallment', expense, transaction: tx })}>
                {expense.generatedTransactionIds.includes(tx.id) ? 'Cancelar parcela' : 'Desvincular parcela'}
              </button>
            </>}
          </InstallmentRow>)}</ul>
        </details>}
      </section>;
    })}
    {project.legacyTransactions.length > 0 && <section className={card + ' grid gap-3'}>
      <h4 className="font-extrabold">Compromissos do projeto original</h4>
      <ul className="grid gap-2">{project.legacyTransactions.map(tx => <InstallmentRow key={tx.id} transaction={tx} today={options.today} title={tx.description}>
        {tx.status === 'pending' && <button className={secondary} disabled={busy} onClick={() => payment([tx], true)}>Registrar pagamento</button>}
      </InstallmentRow>)}</ul>
    </section>}
  </>;
}

function Calendar({ project, options, busy, open }: { project: ProjectView; options: ProjectOptions; busy: boolean; open: (editor: Editor) => void }) {
  const [filter, setFilter] = useState<'pending' | 'paid' | 'all'>('pending');
  const entries = [
    ...project.legacyTransactions.map(tx => ({ tx, title: tx.description })),
    ...project.expenses.flatMap(expense => expense.transactions.map(tx => ({ tx, title: expense.description }))),
  ];
  const filtered = entries.filter(({ tx }) => filter === 'all' || tx.status === filter).sort((a, b) =>
    filter === 'paid' ? (b.tx.paymentDate ?? b.tx.dueDate).localeCompare(a.tx.paymentDate ?? a.tx.dueDate)
      : a.tx.dueDate.localeCompare(b.tx.dueDate));
  const overdue = entries.filter(({ tx }) => tx.status === 'pending' && tx.dueDate < options.today).length;
  const next = entries.filter(({ tx }) => tx.status === 'pending' && tx.dueDate >= options.today)
    .sort((a, b) => a.tx.dueDate.localeCompare(b.tx.dueDate))[0]?.tx;
  return <>
    <section className={card + ' grid gap-3'}>
      <h3 className="flex items-center gap-2 font-extrabold"><CalendarDays size={19} />Datas importantes</h3>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Metric label="Início" value={readableDate(project.startDate)} />
        <Metric label="Previsão de conclusão" value={readableDate(project.endDate)} />
        <Metric label="Próximo vencimento" value={next ? readableDate(next.dueDate) : 'Sem vencimento'} />
        <Metric label="Parcelas atrasadas" value={String(overdue)} color={overdue ? 'text-app-negative' : ''} />
      </dl>
    </section>
    <section className={card + ' grid gap-3'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-extrabold">Compromissos agendados</h3>
        <div className="flex flex-wrap gap-1" aria-label="Filtrar compromissos">
          {(['pending', 'paid', 'all'] as const).map(id => <button key={id} className={id === filter ? primary : secondary}
            aria-pressed={id === filter} onClick={() => setFilter(id)}>{id === 'pending' ? 'Pendentes' : id === 'paid' ? 'Pagos' : 'Todos'}</button>)}
        </div>
      </div>
      {filtered.length === 0 && <p className="text-sm text-app-muted">Nenhum compromisso neste filtro.</p>}
      <ul className="grid gap-2">
        {filtered.map(({ tx, title }) => <InstallmentRow key={tx.id} transaction={tx} title={title} today={options.today}
          payer={options.members.find(item => item.id === (tx.paidByUserId ?? tx.userId))?.name}>
          {tx.status === 'pending' && <button className={secondary} disabled={busy}
            onClick={() => open({ kind: 'payment', transactions: [tx], partialAllowed: true })}>Registrar pagamento</button>}
        </InstallmentRow>)}
      </ul>
    </section>
  </>;
}

function monthLabel(value: string) {
  return new Intl.DateTimeFormat('pt-BR', { month: 'short', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(value + '-01T00:00:00Z'));
}

function Savings({ project, options, busy, open }: { project: ProjectView; options: ProjectOptions; busy: boolean; open: (editor: Editor) => void }) {
  const { savingsGoalCents, savedCents, savingsGapCents, monthlyNeededCents, projectedMonth } = project.summary;
  const selected = options.caixinhas.filter(item => project.savingsIds.includes(item.id));
  return <>
    <section className={card + ' grid gap-3'}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-extrabold">Reserva do projeto</h3>
        <button className={secondary} disabled={busy} onClick={() => open({ kind: 'savings' })}>Editar meta e caixinhas</button></div>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Metric label="Meta de economia" value={brl(savingsGoalCents)} />
        <Metric label="Total guardado" value={brl(savedCents)} color="text-app-positive" />
        <Metric label="Falta guardar" value={brl(savingsGapCents)} />
        <Metric label="Por mês para chegar ao prazo" value={monthlyNeededCents === null ? 'Prazo a definir' : brl(monthlyNeededCents)} />
        <Metric label="Projeção pelo ritmo observado" value={projectedMonth ? monthLabel(projectedMonth) : 'Sem histórico suficiente'} />
      </dl>
      <Progress title="Meta de economia atingida" value={savedCents} total={savingsGoalCents} />
      <h4 className="text-sm font-bold">Caixinhas vinculadas</h4>
      {selected.length === 0 ? <p className="text-sm text-app-muted">Vincule uma caixinha para acompanhar a reserva.</p>
        : <ul className="grid gap-1">{selected.map(item => <li key={item.id} className="flex flex-wrap justify-between gap-2 rounded-xl bg-app-canvas p-3 text-sm">
          <span className="break-all">{item.name}</span><strong>{brl(item.currentBalanceCents)}</strong>
        </li>)}</ul>}
    </section>
    <section className={card + ' grid gap-3'}>
      <h3 className="font-extrabold">Evolução mensal</h3>
      <MonthlyBars entries={project.savingsHistory} empty="A evolução começa quando você vincula suas caixinhas." />
    </section>
  </>;
}

export function ProjectsView({ viewMode, userId, categories, accounts, onFinanceChange, onAsk, renderLegacy }: {
  viewMode: ViewSpaceMode; userId: string; categories: Category[]; accounts: FinancialAccount[];
  onFinanceChange: () => Promise<void>; onAsk: (id: string, name: string) => void; renderLegacy: (id: string, onChange: () => Promise<void>) => ReactNode;
}) {
  const [projects, setProjects] = useState<ProjectCard[] | null>(null);
  const [project, setProject] = useState<ProjectView | null>(null);
  const [id, setId] = useState('');
  const [options, setOptions] = useState<ProjectOptions | null>(null);
  const [tab, setTab] = useState<Tab>('overview');
  const [editor, setEditor] = useState<Editor | null>(null);
  const [legacyOpen, setLegacyOpen] = useState(false);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const editingRef = useRef<HTMLDivElement>(null);
  const base = '/api/projects';
  const query = '?viewMode=' + viewMode;
  const selected = project?.id === id ? project : null;

  useEffect(() => {
    const controller = new AbortController();
    const request = { signal: controller.signal };
    const fetchOptions = apiRequest<ProjectOptions>(base + '/options' + query + (id ? '&projectId=' + id : ''), request);
    const fetchData = id ? apiRequest<{ project: ProjectView }>(base + '/' + id + query, request)
      .then(result => { if (!controller.signal.aborted) setProject(result.project); })
      : apiRequest<{ projects: ProjectCard[] }>(base + query, request)
        .then(result => { if (!controller.signal.aborted) setProjects(result.projects); });
    void Promise.all([fetchOptions, fetchData]).then(([data]) => {
      if (!controller.signal.aborted) setOptions(data);
    }).catch((cause: Error) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [query, id, refresh]);

  useEffect(() => {
    if (editor) editingRef.current?.scrollIntoView({ block: 'nearest' });
  }, [editor]);

  function navigate(next: string) {
    setId(next);
    setEditor(null);
    setLegacyOpen(false);
    setError('');
    setTab('overview');
  }

  function open(form: Editor) {
    setError('');
    setLegacyOpen(false);
    setEditor(form);
  }

  async function save(path: string, payload: object, method = 'PUT', financial = false) {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await apiRequest<{ project?: ProjectView; deleted?: boolean }>(base + '/' + path + query, {
        method, body: JSON.stringify({ revision: selected?.revision, ...payload }),
      });
      if (result.project) {
        setProject(result.project);
        setId(result.project.id);
      } else if (result.deleted) {
        setProjects(items => items?.filter(item => item.id !== id) ?? null);
        navigate('');
      }
      setEditor(null);
      if (financial) void onFinanceChange();
      if (path.endsWith('/savings')) setRefresh(value => value + 1);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível salvar.');
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function renderEditor() {
    if (!editor || !options) return null;
    const props = { busy, onClose: () => { setEditor(null); setError(''); } };
    if (editor.kind === 'new') return <ProjectForm key={editor.id} {...props} options={options} userId={userId}
      onSave={body => save(editor.id, body)} />;
    if (!selected) return null;
    const expensePath = 'expense' in editor && editor.expense ? id + '/expenses/' + editor.expense.id : '';
    switch (editor.kind) {
      case 'project': return <ProjectForm {...props} options={options} userId={userId} project={selected} onSave={body => save(id, body)} />;
      case 'expense': return <ExpenseForm key={editor.id} {...props} categories={categories} today={options.today}
        expense={editor.expense} onSave={body => save(id + '/expenses/' + editor.id, body)} />;
      case 'schedule': return <InstallmentForm {...props} expense={editor.expense} term={editor.term}
        onSave={body => save(expensePath + '/installments', body, 'POST', true)} />;
      case 'link': return <LinkExpenseForm {...props} expense={editor.expense} projectId={id} endpoint={base + '/options' + query}
        onSave={body => save(expensePath + '/installments', body, 'POST')} />;
      case 'terms': return <InstallmentTermsForm key={editor.termsId} {...props} expense={editor.expense} term={editor.term}
        onSave={body => save(expensePath + '/terms/' + editor.termsId, body)} />;
      case 'editInstallment': return <ScheduleEditForm {...props} transaction={editor.transaction}
        onSave={body => save(expensePath + '/installments/' + editor.transaction.id, body, 'PUT', true)} />;
      case 'cancelInstallment': {
        const tx = editor.transaction;
        const generated = editor.expense.generatedTransactionIds.includes(tx.id);
        return <section className={card + ' grid gap-3'}>
          <h3 className="font-extrabold">{generated ? 'Cancelar a parcela?' : 'Desvincular a parcela?'}</h3>
          <p className="text-sm text-app-muted">{generated ? 'A parcela pendente sai do calendário financeiro.' :
            'O lançamento continua no extrato. Apenas o vínculo com o projeto será removido.'} O valor volta para o saldo sem vencimento do contrato.</p>
          <div className="flex flex-wrap gap-2">
            <button className={secondary} disabled={busy} onClick={props.onClose}>Voltar</button>
            <button className={primary} disabled={busy} onClick={() => void save(expensePath + '/installments/' + tx.id,
              { expectedAmountCents: tx.amountCents, expectedDueDate: tx.dueDate }, 'DELETE', true)}>Confirmar</button>
          </div>
        </section>;
      }
      case 'savings': return <SavingsForm {...props} options={options} project={selected} onSave={body => save(id + '/savings', body)} />;
      case 'payment': return <PaymentForm {...props} transactions={editor.transactions} partialAllowed={editor.partialAllowed}
        options={options} accounts={accounts} userId={userId} onSave={body => save(id + '/payments', body, 'POST', true)} />;
      case 'delete':
      case 'deleteExpense':
      case 'deleteTerms': return <section className={card + ' grid gap-3'}>
        <h3 className="font-extrabold">{editor.kind === 'delete' ? 'Excluir projeto?' : editor.kind === 'deleteTerms' ? 'Excluir lote?' : 'Excluir despesa?'}</h3>
        {editor.kind === 'delete' && <p className="text-sm text-app-muted">As transações e os saldos das caixinhas serão preservados.</p>}
        <div className="flex flex-wrap gap-2">
          <button className={secondary} disabled={busy} onClick={props.onClose}>Cancelar</button>
          <button className={primary} disabled={busy} onClick={() => void save(editor.kind === 'delete' ? id : editor.kind === 'deleteTerms' ? expensePath + '/terms/' + editor.termsId : expensePath, {}, 'DELETE')}>Confirmar exclusão</button>
        </div>
      </section>;
    }
  }

  return <section className="grid min-w-0 gap-4 pb-14 lg:pb-0">
    {!id && <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="flex items-center gap-2 text-xl font-extrabold"><FolderKanban className="text-app-accent" size={23} />Projetos</h2>
        <p className="text-sm text-app-muted">Planeje objetivos, acompanhe parcelas e organize sua reserva.</p></div>
      <button className={primary} disabled={busy || !options || !!editor} onClick={() => open({ kind: 'new', id: crypto.randomUUID() })}><Plus size={18} />Novo projeto</button>
    </header>}
    {id && <div><button className={secondary} disabled={busy} onClick={() => navigate('')}><ArrowLeft size={17} />Voltar aos projetos</button></div>}
    {selected && <header className={card + ' grid gap-4'}>
      <div className="flex items-start gap-3"><ProjectIcon project={selected} /><div className="min-w-0">
        <p className="text-xs font-bold text-app-accent">{PLAN_TYPES[selected.type]} · {PROJECT_STATES[selected.status]}</p>
        <h2 className="break-words text-xl font-extrabold sm:text-2xl">{selected.name}</h2>
        <p className="text-xs text-app-muted">{viewMode === 'shared' ? 'Nosso espaço' : 'Meu espaço'} · até {readableDate(selected.endDate)}</p>
      </div></div>
      {selected.description && <p className="whitespace-pre-wrap break-words text-sm text-app-muted">{selected.description}</p>}
      <div className="flex flex-wrap gap-2">
        <button className={secondary} disabled={busy} onClick={() => open({ kind: 'project' })}>Editar projeto</button>
        <button className={secondary} disabled={busy} onClick={() => onAsk(selected.id, selected.name)}><CircleHelp size={17} />Perguntar ao assistente</button>
        {selected.canDelete && <button className={secondary + ' text-app-negative'} disabled={busy} onClick={() => open({ kind: 'delete' })}>Excluir projeto</button>}
      </div>
    </header>}
    {error && <div role="alert" className={card + ' grid gap-2 text-sm text-app-negative'}>
      <p>{error}</p><div><button className={secondary} disabled={busy} onClick={() => {
        setError(''); setEditor(null); setRefresh(value => value + 1);
      }}>Atualizar dados</button></div>
    </div>}
    {editor && <div ref={editingRef}>{renderEditor()}</div>}
    {(!id && !projects || id && !selected) && !error && <p role="status" className="text-sm text-app-muted">Carregando projetos…</p>}
    {!id && !editor && projects?.length === 0 && <div className={card + ' py-8 text-center text-sm text-app-muted'}>
      <Target className="mx-auto mb-2 text-app-accent" size={28} />Nenhum projeto por aqui ainda.
    </div>}
    {!id && !editor && projects && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {projects.map(item => <button key={item.id} className={card + ' grid gap-4 text-left hover:border-app-accent'}
        onClick={() => navigate(item.id)}>
        <div className="flex items-start gap-3">
          <ProjectIcon project={item} />
          <div className="min-w-0 flex-1"><span className="text-xs font-semibold text-app-accent">{PROJECT_STATES[item.status]}</span>
            <strong className="block break-words text-lg">{item.name}</strong></div>
          <ArrowUpRight className="shrink-0 text-app-muted" size={18} />
        </div>
        <dl className="grid grid-cols-2 gap-2">
          <Metric label="Planejado" value={brl(item.summary.plannedCents)} />
          <Metric label="Pago" value={brl(item.summary.paidCents)} />
        </dl>
        <Progress title="Pago sobre o orçamento" value={item.summary.paidCents} total={item.summary.plannedCents} />
        <span className="flex items-center gap-2 text-xs text-app-muted"><CalendarDays size={16} />Prazo {readableDate(item.endDate)}</span>
      </button>)}
    </div>}
    {selected && options && <>
      <nav aria-label="Detalhes do projeto" className="grid grid-cols-2 gap-1 rounded-2xl border border-app-border bg-app-surface p-1 sm:grid-cols-4">
        {(Object.keys(tabs) as Tab[]).map(key => <button key={key} type="button" aria-pressed={tab === key} disabled={busy}
          className={'min-h-10 rounded-xl px-2 py-2 text-xs font-bold sm:text-sm ' + (tab === key ? 'bg-brand-petrol text-white' : 'text-app-muted hover:text-app-text')}
          onClick={() => { setTab(key); setEditor(null); setError(''); }}>{tabs[key]}</button>)}
      </nav>
      {!editor && tab === 'overview' && <>
        <Overview project={selected} members={options.members} />
        {selected.hasLegacyDetails && <div className="grid gap-3">
          <div><button className={secondary} aria-expanded={legacyOpen} onClick={() => setLegacyOpen(!legacyOpen)}>
            {legacyOpen ? 'Fechar dados do projeto original' : 'Ver dados do projeto original'}
          </button></div>
          {legacyOpen && renderLegacy(selected.id, async () => {
            await onFinanceChange();
            setRefresh(value => value + 1);
          })}
        </div>}
      </>}
      {!editor && tab === 'expenses' && <Expenses project={selected} categories={categories} options={options} busy={busy} open={open} />}
      {!editor && tab === 'calendar' && <Calendar project={selected} options={options} busy={busy} open={open} />}
      {!editor && tab === 'savings' && <Savings project={selected} options={options} busy={busy} open={open} />}
    </>}
  </section>;
}
