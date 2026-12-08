import type { ComparatorRecord } from '../src/types/comparators.js';
import { PLAN_TYPES, type PlanningRecord } from '../src/types/planning.js';

export function comparatorFromProject(plan: PlanningRecord): ComparatorRecord | null {
  if (plan.type === 'property' || plan.project?.origin === 'project') return null;
  const selected = plan.vendors.find(vendor => vendor.status === 'contracted') ??
    plan.vendors.find(vendor => vendor.status === 'selected');
  return {
    id: plan.id,
    ownerId: plan.ownerId,
    spaceId: plan.spaceId,
    name: plan.name,
    model: plan.type === 'wedding' ? 'venue' : plan.type === 'vehicle' ? 'car' : 'blank',
    legacyType: PLAN_TYPES[plan.type],
    quantity: null,
    revision: 0,
    criteria: [],
    options: plan.vendors.map(vendor => ({
      id: vendor.id,
      name: vendor.name,
      location: vendor.address ?? '',
      description: vendor.details,
      priceCents: vendor.quoteCents,
      downPaymentPercent: vendor.quoteCents > 0 ? (vendor.depositCents ?? 0) / vendor.quoteCents * 100 : 0,
      installments: 1,
      monthlyInterestPercent: 0,
      status: vendor.id === selected?.id ? 'chosen' : vendor.status === 'favorite' || vendor.status === 'rejected' ?
        vendor.status : 'reviewing',
      ratings: {},
      comments: [],
    })),
  };
}
