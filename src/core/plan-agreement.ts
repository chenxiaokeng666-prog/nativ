import crypto from 'node:crypto';
import fs from 'node:fs';
import { parseJsonLoose, resolveState, statePath, type MasterPlan } from '../modules/state/index.js';

/** What the human agreed to: the milestones and, per milestone, its task ids. */
export interface PlanAgreement {
  planHash: string;
  milestoneIds: string[];
  taskIds: Record<string, string[]>;
  goals: unknown[];
  at: string;
  by: string | null;
}

const agreementFile = (root: string): string => statePath(resolveState(root), 'planAgreement');

/** The plan file text and its hash; null when the plan cannot be read. */
export function readPlanWithHash(root: string): { plan: MasterPlan; hash: string } | null {
  const text = fs.readFileSync(statePath(resolveState(root), 'plan'), 'utf8');
  const plan = parseJsonLoose<MasterPlan>(text);
  if (!plan || !Array.isArray(plan.milestones)) return null;
  return { plan, hash: crypto.createHash('sha256').update(text).digest('hex').slice(0, 16) };
}

export function readAgreement(root: string): PlanAgreement | null {
  const file = agreementFile(root);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8')) as PlanAgreement;
}

/** Replaces the agreement record. */
export function writeAgreement(root: string, record: PlanAgreement): void {
  fs.writeFileSync(agreementFile(root), JSON.stringify(record, null, 2) + '\n');
}

/** True when the task belongs to an agreed milestone. */
export function isInsideAgreement(root: string, taskId: string): boolean {
  const agreement = readAgreement(root);
  if (!agreement) return false;
  return Object.values(agreement.taskIds).some((ids) => ids.includes(taskId));
}
