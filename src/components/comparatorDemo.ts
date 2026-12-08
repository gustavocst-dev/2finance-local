import type { Comparator, ComparatorOption } from '../types/comparators';

const options: ComparatorOption[] = [
  {
    id: 'lima', name: 'Salão Lima', location: 'Centro', description: 'Espaço coberto com mesas incluídas.',
    priceCents: 1_200_000, downPaymentPercent: 20, installments: 6, monthlyInterestPercent: 0,
    status: 'favorite', ratings: { location: 4, capacity: 5, structure: 4 },
    comments: [{ id: 'example', date: '2026-06-18T15:00:00Z', text: 'O orçamento de exemplo inclui mesas e cadeiras.' }],
  },
  {
    id: 'ipe', name: 'Espaço Ipê', location: 'Zona Norte', description: 'Salão com área externa e estacionamento.',
    priceCents: 1_100_000, downPaymentPercent: 10, installments: 8, monthlyInterestPercent: 1.2,
    status: 'reviewing', ratings: { location: 5, capacity: 3, structure: 4 }, comments: [],
  },
  {
    id: 'cedro', name: 'Casa Cedro', location: 'Zona Sul', description: 'Proposta de pagamento à vista.',
    priceCents: 1_300_000, downPaymentPercent: 100, installments: 1, monthlyInterestPercent: 0,
    status: 'reviewing', ratings: { location: 3, capacity: 5, structure: 5 }, comments: [],
  },
];

export const comparatorDemo: Comparator[] = [{
  id: 'demo-venue', name: 'Festa de 150 convidados', model: 'venue', quantity: { amount: 150, label: 'convidados' },
  criteria: [
    { id: 'location', name: 'Localização', weight: 2 },
    { id: 'capacity', name: 'Capacidade', weight: 5 },
    { id: 'structure', name: 'Infraestrutura', weight: 3 },
  ],
  options, revision: 0,
}];
