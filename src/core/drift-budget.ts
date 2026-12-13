import type { MasterPlan } from '../modules/state/index.js';
import type { PlanAgreement } from './plan-agreement.js';

/** Share of the agreed tasks that may be added before the human must re-agree. */
const BUDGET_SHARE = 0.2;

export interface DriftBudgetResult {
  status: 'ok' | 'needs_re_agreement' | 'not_agreed';
  /** Tasks allowed on top of the agreed ones. */
  budget: number;
  /** Tasks added since the agreement; drops never lower this. */
  used: number;
  agreed: number;
}

/** Budget is ceil(20%) of the agreed tasks, at least 1; every added task counts. */
export function driftBudget(
  plan: Pick<MasterPlan, 'milestones'>,
  agreement: Pick<PlanAgreement, 'milestoneIds' | 'taskIds'> | null,
  milestoneId: string,
): DriftBudgetResult {
  const agreedIds = agreement?.taskIds[milestoneId];
  if (!agreement || !agreedIds || !agreement.milestoneIds.includes(milestoneId)) {
    return { status: 'not_agreed', budget: 0, used: 0, agreed: 0 };
  }
  const budget = Math.max(1, Math.ceil(agreedIds.length * BUDGET_SHARE));
  const known = new Set(agreedIds);
  const current = plan.milestones.find((m) => m.id === milestoneId)?.tasks ?? [];
  const used = current.filter((t) => !known.has(t.id)).length;
  const status = used > budget ? 'needs_re_agreement' : 'ok';
  return { status, budget, used, agreed: agreedIds.length };
}
