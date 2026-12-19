import crypto from 'node:crypto';
import fs from 'node:fs';
import {
  matchesTarget,
  parseJsonLoose,
  resolveState,
  statePath,
  type MasterPlan,
} from '../modules/state/index.js';
import { planStore } from '../modules/plan/index.js';

/** A goal the human agreed to, with the file areas it may change. */
export interface PlanGoal {
  id: string;
  text: string;
  areas: string[];
}

/** What the human agreed to: the milestones and, per milestone, its task ids. */
export interface PlanAgreement {
  planHash: string;
  milestoneIds: string[];
  taskIds: Record<string, string[]>;
  goals: PlanGoal[];
  at: string;
  by: string | null;
}

const agreementFile = (root: string): string => statePath(resolveState(root), 'planAgreement');

/** The plan file text and its hash; null when the plan cannot be read. */
export function readPlanWithHash(root: string): { plan: MasterPlan; hash: string } | null {
  const text = fs.readFileSync(planStore.planStorePath(root), 'utf8');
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

const MAX_FIX_LINKS = 5;

/** True when the task is agreed, or fixes a task that is, within 5 fixes links. */
export function isInsideAgreement(root: string, taskId: string): boolean {
  const agreement = readAgreement(root);
  if (!agreement) return false;
  const agreed = new Set(Object.values(agreement.taskIds).flat());
  const tasks = readPlanWithHash(root)?.plan.milestones.flatMap((m) => m.tasks) ?? [];
  const fixesOf = new Map(tasks.map((t) => [t.id, (t.fixes ?? []).map((f) => f.taskId)]));
  let level = [taskId];
  for (let links = 0; links <= MAX_FIX_LINKS; links++) {
    if (level.some((id) => agreed.has(id))) return true;
    level = level.flatMap((id) => fixesOf.get(id) ?? []);
  }
  return false;
}

/** Parses `G1=<text>@<glob,glob>`; the last `@` splits text from areas. Throws on a bad value. */
export function parseGoal(value: string): PlanGoal {
  const eq = value.indexOf('=');
  const at = value.lastIndexOf('@');
  const id = eq > 0 ? value.slice(0, eq).trim() : '';
  if (!/^G\d+$/.test(id)) throw new Error(`Goal id must look like G1: "${value}".`);
  if (at < eq) throw new Error(`Goal ${id} needs "@<areas>" after its text.`);
  const areas = value.slice(at + 1).split(',').map((a) => a.trim()).filter(Boolean);
  if (!areas.length) throw new Error(`Goal ${id} needs at least one area.`);
  return { id, text: value.slice(eq + 1, at).trim(), areas };
}

/** Parses every --goal value; goal ids must be unique. */
export function parseGoals(values: string[]): PlanGoal[] {
  const goals = values.map(parseGoal);
  const seen = new Set<string>();
  for (const goal of goals) {
    if (seen.has(goal.id)) throw new Error(`Goal id ${goal.id} is given twice.`);
    seen.add(goal.id);
  }
  return goals;
}

/** True when every file is inside at least one area of the goal. */
export function goalCoversFiles(root: string, goalId: string, files: string[]): boolean {
  const goal = readAgreement(root)?.goals.find((g) => g.id === goalId);
  if (!goal) return false;
  return files.every((file) => goal.areas.some((area) => matchesTarget(file, area)));
}
