import type { ProjectSettings } from './projects.js';
import type { Transaction } from './finance.js';

export const PLAN_TYPES = {
  property: 'Imóvel',
  wedding: 'Casamento',
  business: 'Empresa ou negócio',
  renovation: 'Reforma',
  trip: 'Viagem',
  event: 'Evento',
  vehicle: 'Compra de veículo',
  construction: 'Construção',
  personal: 'Projeto pessoal',
  custom: 'Personalizado',
} as const;

export const PROPERTY_COSTS = {
  downPayment: 'Entrada',
  monthly: 'Mensal',
  interim: 'Intermediária',
  annual: 'Anual',
  reinforcement: 'Reforço',
  financing: 'Financiamento',
  fee: 'Taxa',
  additional: 'Custo adicional',
} as const;

export const VENDOR_STATES = {
  reviewing: 'Em análise',
  favorite: 'Favorita',
  selected: 'Selecionada',
  rejected: 'Descartada',
  contracted: 'Contratada',
} as const;

export interface Vendor {
  id: string;
  name: string;
  category: string;
  status: keyof typeof VENDOR_STATES;
  quoteCents: number;
  details: string;
  capacity: string;
  terms: string;
  contact: string;
  website: string;
  notes: string;
  address?: string;
  instagram?: string;
  photoUrl?: string;
  depositCents?: number;
  validUntil?: string;
}

export interface BusinessEntry {
  id: string;
  description: string;
  category: string;
  type: 'income' | 'expense';
  amountCents: number;
  dueDate: string;
  paymentDate: string;
}

export interface PlanningRecord {
  id: string;
  name: string;
  type: keyof typeof PLAN_TYPES;
  ownerId: string;
  spaceId: string | null;
  budgetCents: number;
  downPaymentCents: number;
  startDate: string;
  endDate: string;
  address: string;
  institution: string;
  terms: string;
  description: string;
  documentUrl: string;
  coverUrl: string;
  links: { transactionId: string; kind: string }[];
  requests: string[];
  vendors: Vendor[];
  businessEntries: BusinessEntry[];
  project?: ProjectSettings;
}

export type PlanView = Omit<PlanningRecord, 'links' | 'requests' | 'project'> & {
  members: { id: string; name: string }[];
  commitments: { transaction: Transaction; kind: string }[];
};

export function planningDate(firstDate: string, monthOffset: number): string {
  const [year, month, day] = firstDate.split('-').map(Number);
  const target = new Date(Date.UTC(2000, 0, 1));
  target.setUTCFullYear(year, month + monthOffset, 0);
  target.setUTCDate(Math.min(day, target.getUTCDate()));
  return target.toISOString().slice(0, 10);
}
