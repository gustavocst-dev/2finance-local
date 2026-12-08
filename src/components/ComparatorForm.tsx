import { useState, type FormEvent } from 'react';
import { COMPARATOR_MODELS, MODEL_CRITERIA, type Comparator, type ComparatorModel } from '../types/comparators';
import { comparatorCard as card, comparatorControl as control, comparatorPrimary as primary, comparatorSecondary as secondary, showComparatorValidation, clearComparatorValidation } from './comparatorStyles';

export type ComparatorDetails = Pick<Comparator, 'name' | 'model' | 'quantity' | 'criteria'>;
const suggestions = (model: ComparatorModel) => MODEL_CRITERIA[model].map(name => ({ id: crypto.randomUUID(), name, weight: 1 }));
export const newComparatorDetails = (model: ComparatorModel): ComparatorDetails =>
  ({ name: '', model, quantity: null, criteria: suggestions(model) });

export function ComparatorForm({ initial, editing, busy, onSave, onCancel }: {
  initial: ComparatorDetails;
  editing: boolean;
  busy: boolean;
  onSave: (details: ComparatorDetails) => void;
  onCancel: () => void;
}) {
  const [details, setDetails] = useState(initial);
  const patch = (changes: Partial<ComparatorDetails>) => setDetails(current => ({ ...current, ...changes }));
  const [error, setError] = useState('');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get('name')).trim();
    const amount = Number(data.get('amount'));
    const label = String(data.get('label')).trim();
    const criteria = details.criteria.map(criterion => ({ ...criterion, name: criterion.name.trim() }));
    if (!name || (!!amount !== !!label) || criteria.some(criterion => !criterion.name)) {
      setError('Informe o nome, preencha quantidade e unidade em conjunto e nomeie todos os critérios.');
      return;
    }
    onSave({ name, model: details.model, quantity: amount ? { amount, label } : null, criteria });
  }

  return <form className={`${card} grid gap-4`} onSubmit={submit} onInvalidCapture={showComparatorValidation} onInputCapture={clearComparatorValidation}>
    <h3 className="text-lg font-extrabold">{editing ? 'Editar comparador' : 'Novo comparador'}</h3>
    <label className="grid gap-1 text-sm font-semibold">Modelo
      <select className={control} value={details.model} disabled={editing} onChange={event => {
        const model = event.target.value as ComparatorModel;
        patch({ model, criteria: suggestions(model) });
      }}>
        {Object.entries(COMPARATOR_MODELS).map(([model, name]) => <option key={model} value={model}>{name}</option>)}
      </select>
    </label>
    <label className="grid gap-1 text-sm font-semibold">Nome do comparador
      <input className={control} name="name" defaultValue={initial.name} required maxLength={100} />
    </label>
    <fieldset className="grid min-w-0 gap-2 sm:grid-cols-2">
      <legend className="mb-1 font-bold">Custo por unidade (opcional)</legend>
      <label className="grid gap-1 text-sm font-semibold">Quantidade
        <input className={control} name="amount" type="number" inputMode="numeric" min={1} max={1000000}
          placeholder="Ex. 150" defaultValue={initial.quantity?.amount} />
      </label>
      <label className="grid gap-1 text-sm font-semibold">Unidade
        <input className={control} name="label" maxLength={45} placeholder="Ex. convidados" defaultValue={initial.quantity?.label} />
      </label>
    </fieldset>
    <fieldset className="grid min-w-0 gap-2">
      <legend className="mb-1 font-bold">Critérios</legend>
      {details.criteria.map((criterion, index) => <div key={criterion.id} className="flex flex-wrap items-start gap-2 sm:flex-nowrap">
        <input className={`${control} flex-1`} aria-label={`Nome do critério ${index + 1}`} value={criterion.name} required maxLength={60}
          onChange={event => patch({ criteria: details.criteria.map(item => item.id === criterion.id ? { ...item, name: event.target.value } : item) })} />
        <button type="button" className={secondary} aria-label={`Remover critério ${index + 1}`}
          onClick={() => patch({ criteria: details.criteria.filter(item => item.id !== criterion.id) })}>Remover</button>
      </div>)}
      <div><button type="button" className={secondary} disabled={details.criteria.length >= 20}
        onClick={() => patch({ criteria: [...details.criteria, { id: crypto.randomUUID(), name: '', weight: 1 }] })}>Adicionar critério</button></div>
    </fieldset>
    {error && <p role="alert" className="text-sm font-semibold">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <button className={primary} disabled={busy}>Salvar comparador</button>
      <button type="button" className={secondary} disabled={busy} onClick={onCancel}>Cancelar</button>
    </div>
  </form>;
}
