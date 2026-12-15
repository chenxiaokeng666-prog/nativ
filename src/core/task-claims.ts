import type { MasterPlan, MasterPlanTask } from '../scanner/types.js';
import { doneTaskIds } from './plan-status.js';

/** A claim with no fresh `task start` for this long is presumed abandoned (crashed or closed agent). */
export const DEFAULT_STALE_HOURS = 4;
export const AGENT_ID_ENV = 'NATIV_AGENT_ID';

export function resolveAgentId(explicit?: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  return (explicit ?? env[AGENT_ID_ENV] ?? '').trim() || undefined;
}

/** Hours since the task was claimed, or null when the claim time is unknown (claimed before claims were recorded). */
export function claimAgeHours(task: { claimedAt?: string }, now = Date.now()): number | null {
  const at = task.claimedAt ? Date.parse(task.claimedAt) : NaN;
  return Number.isFinite(at) ? Math.max(0, (now - at) / 3_600_000) : null;
}

export function isStaleClaim(task: { status: string; claimedAt?: string }, hours = DEFAULT_STALE_HOURS, now = Date.now()): boolean {
  const age = claimAgeHours(task, now);
  return task.status === 'in_progress' && age !== null && age >= hours;
}

/** Why no command may act on a dropped task, or null. Dropping is final, even with --force. */
export function droppedRefusal(task: MasterPlanTask): string | null {
  if (task.status !== 'dropped') return null;
  const why = task.drop?.reason ? ` (${task.drop.reason})` : '';
  return `Task [${task.id}] was dropped${why}. A dropped task is final; add a new task instead.`;
}

/** Why `task start` must not claim this task, or null when it may. */
export function startRefusal(plan: MasterPlan, task: MasterPlanTask, agent: string | undefined, now = Date.now()): string | null {
  const dropped = droppedRefusal(task);
  if (dropped) return dropped;
  if (task.status === 'completed') return `Task [${task.id}] is already completed.`;
  if (task.status === 'blocked') {
    const why = task.notes ? ` (${task.notes})` : '';
    return `Task [${task.id}] is blocked${why}. Resolve it with \`nativ triage\` first; a human can override with \`nativ task start ${task.id} --force\`.`;
  }
  const done = doneTaskIds(plan);
  const waiting = (task.dependencies ?? []).filter((d) => !done.has(d));
  if (waiting.length) return `Task [${task.id}] waits on unfinished dependencies: ${waiting.join(', ')}.`;
  return claimConflict(task, agent, now);
}

/** Why `agent` may not act on a task another explicit id holds a fresh claim on, or null. */
export function claimConflict(task: MasterPlanTask, agent: string | undefined, now = Date.now()): string | null {
  if (task.status !== 'in_progress' || !task.claimedBy || !agent || task.claimedBy === agent) return null;
  if (isStaleClaim(task, DEFAULT_STALE_HOURS, now)) return null;
  return `Task [${task.id}] is already claimed by ${task.claimedBy} since ${task.claimedAt}. ` +
    'Pick another task with `nativ task next`.';
}

const normTarget = (t: string) => t.trim().replace(/\\/g, '/').replace(/^\.\//, '');
const fixedStart = (t: string) => {
  const i = t.search(/[*?]/);
  return i < 0 ? t : t.slice(0, i);
};

/**
 * True when two target entries may name the same file: equal, one folder under the other, or a glob
 * whose fixed start covers the other. Errs toward true for globs; it feeds a warning, not a refusal.
 */
export function targetsOverlap(a: string, b: string): boolean {
  const x = normTarget(a);
  const y = normTarget(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if (!/[*?]/.test(x) && !/[*?]/.test(y)) {
    const dir = (t: string) => `${t.replace(/\/+$/, '')}/`;
    return x.startsWith(dir(y)) || y.startsWith(dir(x));
  }
  const sx = fixedStart(x);
  const sy = fixedStart(y);
  return sx.startsWith(sy) || sy.startsWith(sx);
}

export interface TargetOverlap { taskId: string; claimedBy?: string; targets: string[] }

/** Other in-progress tasks whose target files overlap this task's, with the overlapping entries. */
export function overlappingTasks(plan: MasterPlan, task: MasterPlanTask): TargetOverlap[] {
  const out: TargetOverlap[] = [];
  for (const other of plan.milestones.flatMap((m) => m.tasks)) {
    if (other.id === task.id || other.status !== 'in_progress') continue;
    const targets = (other.targetFiles ?? []).filter((o) => (task.targetFiles ?? []).some((t) => targetsOverlap(o, t)));
    if (targets.length) out.push({ taskId: other.id, ...(other.claimedBy ? { claimedBy: other.claimedBy } : {}), targets });
  }
  return out;
}
