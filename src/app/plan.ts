// Plan use cases: propose a change, edit the plan directly. They return data, never print.
import { proposePlanChange, editPlanDirect, isRefusal } from '../modules/governance/index.js';
import type { PlanChange, EditPlanInput } from '../modules/governance/index.js';
import { refused, type Refused } from './task-shared.js';

export type ProposePlanInput = Parameters<typeof proposePlanChange>[1];
export type PlanChangeResult = { ok: true; change: PlanChange } | Refused;

export function proposePlan(root: string, input: ProposePlanInput): PlanChangeResult {
  const result = proposePlanChange(root, input);
  if (isRefusal(result)) return refused(result.code, result.message);
  return { ok: true, change: result };
}

export function applyPlanEdit(root: string, input: EditPlanInput): PlanChangeResult {
  const result = editPlanDirect(root, input);
  if (isRefusal(result)) return refused(result.code, result.message);
  return { ok: true, change: result };
}
