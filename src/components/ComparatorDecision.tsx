import { useState, type FormEvent } from 'react';
import { comparatorCosts, type Comparator, type ComparatorOption } from '../types/comparators';
import { formatCentsToBRL } from '../utils/currency';
import { getTodayDateString } from '../utils/date';
import { comparatorCard as card, comparatorControl as control, comparatorPrimary as primary, comparatorSecondary as secondary, showComparatorValidation, clearComparatorValidation } from './comparatorStyles';

type DecisionKind = 'goal' | 'payables';

export function ComparatorDecision({ comparator, option, busy, shared, onConfirm }: {
  comparator: Comparator;
  option: ComparatorOption;
  busy: boolean;
  shared: boolean;
  onConfirm: (kind: DecisionKind, dueDate: string) => void;
}) {
  const [kind, setKind] = useState<DecisionKind | null>(null);
  const costs = comparatorCosts(option);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (kind) onConfirm(kind, String(new FormData(event.currentTarget).get('dueDate') ?? ''));
  }

  return <section className={`${card} grid gap-3`}>
    <div>
      <h3 className="font-bold">Decidido</h3>
      <p className="break-words text-sm text-app-muted">Opção escolhida: {option.name}</p>
    </div>
    {comparator.decision ? <p className="text-sm" role="status">{comparator.decision.kind === 'goal'
      ? 'Meta criada em Caixinhas.' : `${comparator.decision.recordIds.length} conta(s) criada(s) em Lançamentos.`}</p> :
      costs.totalCents <= 0 ? <p className="text-sm text-app-muted">Informe um preço maior que zero para gerar uma meta ou contas a pagar.</p> :
      kind ? <form className="grid gap-3" onSubmit={submit} onInvalidCapture={showComparatorValidation} onInputCapture={clearComparatorValidation}>
        <p className="text-sm">Confirme {kind === 'goal' ? 'a nova meta' : 'as contas a pagar'} de <strong>{formatCentsToBRL(costs.totalCents)}</strong>
          {' '}no espaço {shared ? 'Nosso' : 'Meu'}.</p>
        {kind === 'payables' && <>
          <label className="grid max-w-72 gap-1 text-sm font-semibold">
            {costs.downPaymentCents > 0 ? 'Vencimento da entrada' : 'Primeiro vencimento'}
            <input name="dueDate" className={control} type="date" defaultValue={getTodayDateString()} required />
          </label>
          {costs.downPaymentCents > 0 && costs.installmentAmounts.length > 0 &&
            <p className="text-sm text-app-muted">As parcelas começam um mês após a entrada.</p>}
          {shared && <p className="text-sm text-app-muted">As contas são divididas igualmente entre as duas pessoas.</p>}
        </>}
        {comparator.legacyType && <p className="text-sm text-app-muted">
          Confira os lançamentos do projeto original antes de confirmar para evitar registrar a mesma despesa novamente.
        </p>}
        <div className="flex flex-wrap gap-2">
          <button className={primary} disabled={busy}>{kind === 'goal' ? 'Confirmar meta' : 'Confirmar contas a pagar'}</button>
          <button type="button" className={secondary} disabled={busy} onClick={() => setKind(null)}>Cancelar</button>
        </div>
      </form> : <div className="flex flex-wrap gap-2">
        <button className={secondary} disabled={busy} onClick={() => setKind('goal')}>Criar meta</button>
        <button className={secondary} disabled={busy} onClick={() => setKind('payables')}>Criar contas a pagar</button>
      </div>}
  </section>;
}
