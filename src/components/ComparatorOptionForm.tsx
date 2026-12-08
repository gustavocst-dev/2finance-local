import { Star } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { OPTION_STATUS, type ComparatorOption, type Criterion } from '../types/comparators';
import { CurrencyInput } from './CurrencyInput';
import { comparatorCard as card, comparatorControl as control, comparatorPrimary as primary, comparatorSecondary as secondary, showComparatorValidation, clearComparatorValidation } from './comparatorStyles';

export const newOption = (): ComparatorOption => ({
  id: crypto.randomUUID(), name: '', location: '', description: '', priceCents: 0, downPaymentPercent: 0,
  installments: 1, monthlyInterestPercent: 0, status: 'reviewing', ratings: {}, comments: [],
});

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid min-w-0 gap-1 text-sm font-semibold">{label}{children}</label>;
}

export function ComparatorOptionForm({ initial, criteria, busy, decisionLocked, canChoose, onSave, onCancel }: {
  initial: ComparatorOption;
  criteria: Criterion[];
  busy: boolean;
  decisionLocked: boolean;
  canChoose: boolean;
  onSave: (option: ComparatorOption) => void;
  onCancel: () => void;
}) {
  const [priceCents, setPrice] = useState(initial.priceCents);
  const [ratings, setRatings] = useState(initial.ratings);
  const [error, setError] = useState('');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get('name')).trim();
    if (!name || priceCents > 100_000_000_000) {
      setError('Informe um nome e um preço de até R$ 1.000.000.000,00.');
      return;
    }
    onSave({
      ...initial, name, priceCents, ratings, location: String(data.get('location')), description: String(data.get('description')),
      downPaymentPercent: Number(data.get('downPayment')), installments: Number(data.get('installments')),
      monthlyInterestPercent: Number(data.get('interest')), status: (data.get('status') ?? initial.status) as ComparatorOption['status'],
    });
  }

  return <form className={`${card} grid gap-4`} onSubmit={submit} onInvalidCapture={showComparatorValidation} onInputCapture={clearComparatorValidation}>
    <h3 className="text-lg font-extrabold">{initial.name ? 'Editar opção' : 'Nova opção'}</h3>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Nome da opção"><input name="name" className={control} defaultValue={initial.name} required maxLength={100} /></Field>
      <Field label="Local"><input name="location" className={control} defaultValue={initial.location} maxLength={200} /></Field>
      <Field label="Preço"><CurrencyInput className={control} disabled={decisionLocked} valueCents={priceCents} onChangeCents={setPrice} /></Field>
      <Field label="Entrada (%)"><input name="downPayment" readOnly={decisionLocked} className={control} type="number" inputMode="decimal" min={0} max={100} step="any" required defaultValue={initial.downPaymentPercent} /></Field>
      <Field label="Número de parcelas"><input name="installments" readOnly={decisionLocked} className={control} type="number" inputMode="numeric" min={1} max={360} required defaultValue={initial.installments} /></Field>
      <Field label="Juros (% ao mês)"><input name="interest" readOnly={decisionLocked} className={control} type="number" inputMode="decimal" min={0} max={100} step="any" required defaultValue={initial.monthlyInterestPercent} /></Field>
      <Field label="Status"><select name="status" aria-label="Status da opção" disabled={decisionLocked} className={control} defaultValue={initial.status}>
        {Object.entries(OPTION_STATUS).map(([key, value]) => <option key={key} value={key} disabled={key === 'chosen' && !canChoose}>{value}</option>)}
      </select></Field>
    </div>
    <Field label="Descrição"><textarea name="description" className={control} rows={2} defaultValue={initial.description} maxLength={1500} /></Field>
    {criteria.map(criterion => <fieldset key={criterion.id} className="min-w-0">
      <legend className="break-words text-sm font-semibold">{criterion.name}</legend>
      <div className="flex flex-wrap items-center gap-1">
        {[1, 2, 3, 4, 5].map(note => <button key={note} type="button"
          className="flex h-11 w-11 items-center justify-center rounded-xl text-app-accent"
          aria-label={`${criterion.name}: ${note} de 5`} aria-pressed={ratings[criterion.id] === note}
          onClick={() => setRatings(previous => ({ ...previous, [criterion.id]: note }))}>
          <Star aria-hidden="true" size={21} fill={(ratings[criterion.id] ?? 0) >= note ? 'currentColor' : 'none'} />
        </button>)}
        {ratings[criterion.id] && <button type="button" className={secondary}
          aria-label={`Limpar nota de ${criterion.name}`} onClick={() => {
            const next = { ...ratings };
            delete next[criterion.id];
            setRatings(next);
          }}>Limpar nota</button>}
      </div>
    </fieldset>)}
    {error && <p role="alert" className="text-sm font-semibold">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <button className={primary} disabled={busy}>Salvar opção</button>
      <button type="button" className={secondary} disabled={busy} onClick={onCancel}>Cancelar</button>
    </div>
  </form>;
}
