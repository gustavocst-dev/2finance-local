import { useState } from 'react';
import { OPTION_STATUS, compareByScore, comparatorCosts, weightedScore, type Comparator, type ComparatorOption } from '../types/comparators';
import { formatCentsToBRL } from '../utils/currency';
import { ComparatorDecision } from './ComparatorDecision';
import { ComparatorComments } from './ComparatorComments';
import { ComparatorTable } from './ComparatorTable';
import { ComparatorOptionForm, newOption } from './ComparatorOptionForm';
import { comparatorCard as card, comparatorControl as control, comparatorPrimary as primary, comparatorSecondary as secondary } from './comparatorStyles';

export function ComparatorOptions({ comparator, busy, save, shared, onFinanceChange, demo = false }: {
  comparator: Comparator;
  busy: boolean;
  shared: boolean;
  demo?: boolean;
  onFinanceChange?: () => Promise<void>;
  save: (path: string, body: object, method?: string) => Promise<boolean>;
}) {
  const chosen = comparator.options.find(option => option.status === 'chosen');
  const [order, setOrder] = useState<'score' | 'price'>('score');
  const options = [...comparator.options].sort((a, b) => order === 'price'
    ? a.priceCents - b.priceCents || compareByScore(comparator.criteria, a, b)
    : compareByScore(comparator.criteria, a, b));
  const [editing, setEditing] = useState<ComparatorOption | null>(null);

  async function saveOption(option: ComparatorOption) {
    if (await save(`${comparator.id}/options/${option.id}`, { ...option, revision: comparator.revision })) setEditing(null);
  }

  return <div className="grid min-w-0 gap-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-lg font-extrabold">Opções</h3>
      {!demo && <button className={primary} disabled={busy || !!editing || comparator.options.length >= 50}
        onClick={() => setEditing(newOption())}>Nova opção</button>}
    </div>
    {!demo && chosen && !editing && <ComparatorDecision key={chosen.id} comparator={comparator} option={chosen} busy={busy} shared={shared}
      onConfirm={async (kind, dueDate) => {
        if (await save(`${comparator.id}/decision`, { confirmed: true, optionId: chosen.id, kind, dueDate, revision: comparator.revision }, 'POST')) {
          await onFinanceChange?.();
        }
      }} />}
    {editing && <ComparatorOptionForm key={editing.id} initial={editing} criteria={comparator.criteria} busy={busy}
      decisionLocked={comparator.decision?.optionId === editing.id} canChoose={!comparator.decision}
      onSave={option => void saveOption(option)} onCancel={() => setEditing(null)} />}
    {!comparator.options.length && !editing && <p className={card}>Adicione a primeira proposta para começar a comparar.</p>}
    {comparator.criteria.length > 0 && <details className={card}>
      <summary className="cursor-pointer font-bold">Pesos dos critérios</summary>
      <p className="mt-2 text-sm text-app-muted">Na média, entram apenas critérios avaliados com peso de 1 a 5.</p>
      <form key={comparator.revision} className="mt-3 grid gap-2" onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void save(comparator.id, {
          name: comparator.name, model: comparator.model, quantity: comparator.quantity, revision: comparator.revision,
          criteria: comparator.criteria.map(criterion => ({ ...criterion, weight: Number(data.get(criterion.id)) })),
        });
      }}>
        {comparator.criteria.map(criterion => <label key={criterion.id} className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
          <span className="min-w-0 flex-1 break-words">{criterion.name}</span>
          {demo ? <strong>{criterion.weight}/5</strong> : <select name={criterion.id} className={`${control} max-w-24`} defaultValue={criterion.weight} aria-label={`Peso de ${criterion.name}`}>
            {[0, 1, 2, 3, 4, 5].map(weight => <option key={weight} value={weight}>{weight}</option>)}
          </select>}
        </label>)}
        {!demo && <div><button className={secondary} disabled={busy || !!editing}>Salvar pesos</button></div>}
      </form>
    </details>}
    {options.length > 1 && <label className="grid max-w-60 gap-1 text-sm font-semibold">Ordenar por
      <select className={control} value={order} onChange={event => setOrder(event.target.value === 'price' ? 'price' : 'score')}>
        <option value="score">Melhor nota</option><option value="price">Menor preço</option>
      </select>
    </label>}
    <div className="grid min-w-0 gap-3 lg:grid-cols-2">
      {options.map(option => {
        const score = weightedScore(comparator.criteria, option.ratings);
        const costs = comparatorCosts(option, comparator.quantity?.amount);
        const lowestInstallment = costs.installmentAmounts.length ? Math.min(...costs.installmentAmounts) : 0;
        return <article key={option.id} className={`${card} grid content-start gap-2`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="min-w-0 break-words text-lg font-bold">{option.name}</h4>
          <span className="text-sm font-semibold text-app-accent">{OPTION_STATUS[option.status]}</span>
        </div>
        {option.location && <p className="break-words text-sm text-app-muted">{option.location}</p>}
        {option.description && <p className="whitespace-pre-wrap break-words text-sm">{option.description}</p>}
        <p className="text-sm">{score === null ? 'Sem nota geral' : `Nota geral: ${score.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}/5`}</p>
        <p className="text-sm">Preço <strong>{formatCentsToBRL(option.priceCents)}</strong></p>
        <dl className="grid gap-1 text-sm">
          <div className="flex flex-wrap justify-between gap-x-2"><dt>Entrada</dt><dd>{formatCentsToBRL(costs.downPaymentCents)}</dd></div>
          <div className="flex flex-wrap justify-between gap-x-2"><dt>Parcela</dt><dd>{costs.installmentAmounts.length
            ? `${option.installments}× ${formatCentsToBRL(costs.installmentCents)}${lowestInstallment < costs.installmentCents ? ' (ajuste de centavos)' : ''}`
            : 'Sem parcelas'}</dd></div>
          <div className="flex flex-wrap justify-between gap-x-2"><dt>Custo total</dt><dd className="font-bold">{formatCentsToBRL(costs.totalCents)}</dd></div>
          {costs.unitCents !== null && <div className="flex flex-wrap justify-between gap-x-2"><dt>Por unidade ({comparator.quantity?.label})</dt><dd>{formatCentsToBRL(costs.unitCents)}</dd></div>}
        </dl>
        <ComparatorComments comments={option.comments} busy={busy || !!editing}
          add={demo ? undefined : body => save(`${comparator.id}/options/${option.id}/comments`, body, 'POST')} />
        {!demo && <div><button className={secondary} disabled={busy || !!editing} onClick={() => setEditing(option)}>Editar opção</button></div>}
      </article>; })}
    </div>
    {options.length > 1 && <ComparatorTable comparator={comparator} options={options} />}
  </div>;
}
