export const COMPARATOR_MODELS = {
  venue: 'Salão de festa',
  property: 'Imóvel',
  car: 'Carro',
  blank: 'Em branco',
} as const;

export type ComparatorModel = keyof typeof COMPARATOR_MODELS;

export const OPTION_STATUS = {
  reviewing: 'Em análise',
  favorite: 'Favorita',
  rejected: 'Descartada',
  chosen: 'Escolhida',
} as const;

export interface Criterion {
  id: string;
  name: string;
  weight: number;
}

export interface ComparatorOption {
  id: string;
  name: string;
  location: string;
  description: string;
  priceCents: number;
  downPaymentPercent: number;
  installments: number;
  monthlyInterestPercent: number;
  status: keyof typeof OPTION_STATUS;
  ratings: Record<string, number>;
  comments: { id: string; date: string; text: string }[];
}

export interface Comparator {
  id: string;
  name: string;
  model: ComparatorModel;
  quantity: { amount: number; label: string } | null;
  criteria: Criterion[];
  options: ComparatorOption[];
  revision: number;
  legacyType?: string;
  decision?: { optionId: string; kind: 'goal' | 'payables'; recordIds: string[] };
}

export interface ComparatorRecord extends Comparator {
  ownerId: string;
  spaceId: string | null;
}

export function weightedScore(criteria: Criterion[], ratings: ComparatorOption['ratings']): number | null {
  let total = 0;
  let weights = 0;
  for (const { id, weight } of criteria) {
    const rating = ratings[id];
    if (!weight || rating === undefined) continue;
    weights += weight;
    total += rating * weight;
  }
  return weights ? total / weights : null;
}

export function compareByScore(criteria: Criterion[], a: ComparatorOption, b: ComparatorOption): number {
  return (weightedScore(criteria, b.ratings) ?? -1) - (weightedScore(criteria, a.ratings) ?? -1) ||
    a.priceCents - b.priceCents || a.name.localeCompare(b.name, 'pt-BR');
}

export const MODEL_CRITERIA: Record<ComparatorModel, string[]> = {
  venue: ['Localização', 'Capacidade', 'Infraestrutura', 'Serviços incluídos'],
  property: ['Localização', 'Planta', 'Conservação', 'Custos recorrentes'],
  car: ['Consumo', 'Conservação', 'Manutenção', 'Segurança'],
  blank: [],
};

export function comparatorCosts(option: Pick<ComparatorOption, 'priceCents' | 'downPaymentPercent' | 'installments' | 'monthlyInterestPercent'>, quantity?: number) {
  const downPaymentCents = Math.round(option.priceCents * option.downPaymentPercent / 100);
  const financedCents = option.priceCents - downPaymentCents;
  const rate = option.monthlyInterestPercent / 100;
  const count = option.installments;
  let installmentAmounts: number[] = [];
  if (financedCents > 0) {
    if (rate > 0) {
      const factor = -Math.expm1(-count * Math.log1p(rate));
      const exactPayment = factor === 0 ? financedCents / count : financedCents * (rate / factor);
      const totalFinancedCents = Math.round(exactPayment * count);
      const rounded = Math.round(exactPayment);
      const remainder = totalFinancedCents - rounded * count;
      const adjustment = Math.sign(remainder);
      installmentAmounts = Array.from({ length: count }, (_, index) =>
        rounded + (index < Math.abs(remainder) ? adjustment : 0));
    } else {
      const base = Math.floor(financedCents / count);
      const remainder = financedCents % count;
      installmentAmounts = Array.from({ length: count }, (_, index) => base + Number(index < remainder));
    }
  }
  const totalCents = downPaymentCents + installmentAmounts.reduce((total, amount) => total + amount, 0);
  return {
    downPaymentCents, installmentAmounts, installmentCents: Math.max(0, ...installmentAmounts), totalCents,
    unitCents: quantity ? Math.round(totalCents / quantity) : null,
  };
}
