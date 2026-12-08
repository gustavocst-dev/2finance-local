import { comparatorCosts, weightedScore, type Comparator, type ComparatorOption } from '../types/comparators';
import { formatCentsToBRL } from '../utils/currency';
import { comparatorCard as card } from './comparatorStyles';

const formatScore = (value: number) => value.toLocaleString('pt-BR', { maximumFractionDigits: 2 });

export function ComparatorTable({ comparator, options }: { comparator: Comparator; options: ComparatorOption[] }) {
  const costs = options.map(option => comparatorCosts(option, comparator.quantity?.amount));
  const rows = [
    { label: 'Preço', values: options.map(option => option.priceCents), format: formatCentsToBRL, higher: false },
    { label: 'Entrada', values: costs.map(cost => cost.downPaymentCents), format: formatCentsToBRL, higher: false },
    { label: 'Parcela', values: costs.map(cost => cost.installmentCents), format: formatCentsToBRL, higher: false },
    { label: 'Custo total', values: costs.map(cost => cost.totalCents), format: formatCentsToBRL, higher: false },
    ...(comparator.quantity ? [{
      label: `Por unidade (${comparator.quantity.label})`, values: costs.map(cost => cost.unitCents), format: formatCentsToBRL, higher: false,
    }] : []),
    { label: 'Nota geral', values: options.map(option => weightedScore(comparator.criteria, option.ratings)), format: formatScore, higher: true },
    ...comparator.criteria.map(criterion => ({
      label: criterion.name, values: options.map(option => option.ratings[criterion.id] ?? null), format: formatScore, higher: true,
    })),
  ];

  return <section className={card}>
    <h3 className="font-bold" id="comparator-table-title">Lado a lado</h3>
    <div className="mt-2 max-w-full overflow-x-auto rounded-lg" tabIndex={0} role="region" aria-labelledby="comparator-table-title">
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">Menores custos e maiores notas recebem o destaque Melhor.</caption>
        <thead><tr className="border-b border-app-border">
          <th scope="col" className="p-2 text-left">Indicador</th>
          {options.map(option => <th key={option.id} scope="col" className="min-w-32 max-w-52 break-words p-2 text-left">{option.name}</th>)}
        </tr></thead>
        <tbody>{rows.map((row, index) => {
          const eligible = row.values.filter((value, column): value is number => value !== null && options[column].status !== 'rejected');
          const best = eligible.length ? (row.higher ? Math.max(...eligible) : Math.min(...eligible)) : null;
          return <tr key={index} className="border-b border-app-border last:border-0">
            <th scope="row" className="min-w-28 max-w-44 break-words p-2 text-left">{row.label}</th>
            {row.values.map((value, column) => {
              const highlighted = value !== null && value === best && options[column].status !== 'rejected';
              return <td key={options[column].id} className={`p-2 align-top ${highlighted ? 'font-bold text-app-accent' : ''}`}>
                {value === null ? '—' : row.format(value)}
                {highlighted && <span className="ml-1 text-xs">Melhor</span>}
              </td>;
            })}
          </tr>;
        })}</tbody>
      </table>
    </div>
  </section>;
}
