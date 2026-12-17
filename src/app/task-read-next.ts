// Next-task use case. It returns the task to work on; it never prints or exits.
import path from 'node:path';
import { loadPlan, resolveState, statePath } from '../modules/state/index.js';
import type { MasterPlan, MasterPlanMilestone, MasterPlanTask } from '../modules/state/index.js';
import { claimConflict, doneTaskIds, planStore, resolveAgentId } from '../modules/plan/index.js';
import { learningsForTask } from '../modules/learning/index.js';
import { appendEvent } from '../modules/insights/index.js';
import type { Learning } from '../modules/learning/index.js';
import { routeModel, type RoutingDeps } from '../core/routing-shadow.js';
import { findTask, refused, type Refused } from './task-shared.js';

export interface EscalationNote { id: string; status: string; summary: string; resolutionNotes?: string }
export interface StyleNote { text?: string; warnings: string[] }
export interface SpecNote { slices: unknown[]; warnings: string[] }

/** Optional parts (contracts, execution, role guides) the caller injects. */
export interface NextParts {
  roleGuide: (task: MasterPlanTask) => string;
  contractSlice: (task: MasterPlanTask) => string;
  specSlices: (root: string, refs: string[]) => SpecNote;
  style: (root: string, task: MasterPlanTask) => StyleNote;
  priorEscalations: (root: string, taskId: string) => EscalationNote[];
  model: (root: string, task: MasterPlanTask) => Promise<string | null | undefined>;
  brief: (root: string, taskId: string) => Promise<{ worktree: string | null; rules: string[] }>;
}

export interface NextInput {
  root: string;
  /** True adds the spec slices and the recommended model to taskJson. */
  json?: boolean;
  /** Return exactly this task, or a refusal; never another one. */
  taskId?: string;
  /** Replaces the scorecard attempts and model catalog the routing shadow reads. */
  routing?: RoutingDeps;
}

interface ReadyParts {
  roleGuide: string;
  contractSlice: string;
  learnings: Learning[];
  priorEscalations: EscalationNote[];
  style: StyleNote;
}

export type NextResult =
  | Refused
  | { ok: true; state: 'all_done' }
  | { ok: true; state: 'blocked' | 'waiting'; milestoneId: string; milestoneName: string }
  | {
      ok: true;
      state: 'ready';
      milestoneId: string;
      milestoneName: string;
      task: MasterPlanTask;
      roleGuide: string;
      contractSlice: string;
      learnings: Learning[];
      priorEscalations: EscalationNote[];
      style: StyleNote;
      taskJson?: Record<string, unknown>;
    };

/** What a worker needs from a lesson; status and audit fields stay in .ai/learnings.json. */
export function toTaskLearning({ id, insight, details, files }: Learning) {
  return { id, insight, ...(details ? { details } : {}), ...(files ? { files } : {}) };
}

/** The caller's own in_progress task, else the first one no other agent holds fresh. */
function pickInProgress(tasks: MasterPlanTask[], agent: string | undefined, now: number) {
  const active = tasks.filter((t) => t.status === 'in_progress');
  const own = agent ? active.find((t) => t.claimedBy === agent) : undefined;
  return own || active.find((t) => !claimConflict(t, agent, now)) || null;
}

type Pick = { task: MasterPlanTask; milestone: MasterPlanMilestone };

function pickFastPath(plan: MasterPlan, agent: string | undefined, now: number, done: Set<string>) {
  let candidate: Pick | null = null;
  for (const m of plan.milestones) {
    for (const t of m.tasks) {
      if (!t.fastPath) continue;
      if (t.status === 'in_progress') {
        if (claimConflict(t, agent, now)) continue;
        const own = !!agent && t.claimedBy === agent;
        if (own || candidate?.task.status !== 'in_progress') candidate = { task: t, milestone: m };
        if (own) break;
        continue;
      }
      const ready = (t.dependencies || []).every((d) => done.has(d));
      if (t.status === 'pending' && ready && !candidate) candidate = { task: t, milestone: m };
    }
    if (candidate?.task.status === 'in_progress' && (!agent || candidate.task.claimedBy === agent)) break;
  }
  return candidate;
}

async function activeMilestoneOf(plan: MasterPlan, root: string) {
  let active = plan.milestones.find((m) => m.id === plan.activeMilestoneId);
  if (active && active.status !== 'completed') return active;
  active = plan.milestones.find((m) => m.status !== 'completed');
  if (!active) return undefined;
  const id = active.id;
  plan.activeMilestoneId = id;
  await planStore.edit(root, (p) => {
    p.activeMilestoneId = id;
    return null;
  });
  return active;
}

function pickInMilestone(m: MasterPlanMilestone, agent: string | undefined, now: number, done: Set<string>) {
  const running = pickInProgress(m.tasks, agent, now);
  if (running) return running;
  return m.tasks.find((t) => t.status === 'pending' && (t.dependencies || []).every((d) => done.has(d))) || null;
}

async function taskJsonOf(
  root: string, task: MasterPlanTask, parts: NextParts, r: ReadyParts, routing?: RoutingDeps,
) {
  const specResult = task.specRefs?.length ? parts.specSlices(root, task.specRefs) : null;
  const model = await routeModel(root, task, await parts.model(root, task), routing);
  const brief = await parts.brief(root, task.id);
  const { learnings, priorEscalations, style } = r;
  return {
    ...task,
    worktree: brief.worktree,
    rules: brief.rules,
    roleGuide: r.roleGuide,
    recommendedContractSlice: r.contractSlice,
    ...(model ? { recommendedModel: model } : {}),
    ...(specResult ? { specSlices: specResult.slices } : {}),
    ...(specResult?.warnings.length ? { specWarnings: specResult.warnings } : {}),
    ...(learnings.length ? { learnings: learnings.map(toTaskLearning) } : {}),
    ...(priorEscalations.length ? { priorEscalations } : {}),
    ...(style.text ? { styleSlice: style.text } : {}),
    ...(style.warnings.length ? { styleWarnings: style.warnings } : {}),
  };
}

const REFUSED_STATUS: Record<string, string> = {
  completed: 'task_completed', dropped: 'task_dropped', blocked: 'task_blocked',
};

/** A task asked for by id is ready only when it could be started now. */
function askedTask(plan: MasterPlan, taskId: string, agent: string | undefined, done: Set<string>) {
  const found = findTask(plan, taskId);
  if (!found) {
    return refused('unknown_task', `Unknown task ${taskId}. An archived task: nativ task show ${taskId}`);
  }
  const { task, milestone } = found;
  const code = REFUSED_STATUS[task.status];
  if (code) return refused(code, `Task [${taskId}] is ${task.status}`);
  if (task.status === 'in_progress') {
    const held = claimConflict(task, agent, Date.now());
    if (held) return refused('claimed_by_other', `${held} (held by ${task.claimedBy})`);
    return { task, milestone };
  }
  const waiting = (task.dependencies || []).filter((d) => !done.has(d));
  if (waiting.length) {
    return refused('dependencies_unfinished', `Task [${taskId}] waits on: ${waiting.join(', ')}`);
  }
  return { task, milestone };
}

/** Logs which lessons this task received; no event when there were none. */
function recordDelivery(root: string, taskId: string, learnings: Learning[]): void {
  if (!learnings.length) return;
  const by = resolveAgentId();
  appendEvent(root, {
    v: 1,
    at: new Date().toISOString(),
    src: 'cli',
    lane: { id: `cli:${by ?? 'terminal'}` },
    task: { id: taskId, via: 'command' },
    kind: 'task',
    data: { action: 'next', learningsDelivered: learnings.map((l) => l.id) },
  });
}

export async function nextTask(input: NextInput, parts: NextParts): Promise<NextResult> {
  const planPath = statePath(resolveState(path.resolve(input.root)), 'plan');
  const plan = loadPlan(planPath, { silent: true });
  if (!plan) return refused('no_plan', `No usable plan at ${planPath}`);

  const root = path.dirname(path.dirname(planPath));
  const agent = resolveAgentId();
  const now = Date.now();
  const done = doneTaskIds(plan);
  let fast: Pick | null = null;
  if (input.taskId) {
    const asked = askedTask(plan, input.taskId, agent, done);
    if ('ok' in asked) return asked;
    fast = asked;
  } else {
    fast = pickFastPath(plan, agent, now, done);
  }
  let milestone = fast?.milestone;
  let task = fast?.task ?? null;

  if (!fast) {
    milestone = await activeMilestoneOf(plan, path.resolve(input.root));
    if (!milestone) return { ok: true, state: 'all_done' };
    task = pickInMilestone(milestone, agent, now, done);
    if (!task) {
      const blocked = milestone.tasks.some((t) => t.status === 'blocked');
      const state = blocked ? 'blocked' : 'waiting';
      return { ok: true, state, milestoneId: milestone.id, milestoneName: milestone.name };
    }
  }
  if (!milestone || !task) return refused('no_task', 'No task selected');

  const ready: ReadyParts = {
    roleGuide: parts.roleGuide(task),
    contractSlice: parts.contractSlice(task),
    learnings: learningsForTask(path.resolve(input.root), task),
    priorEscalations: parts.priorEscalations(root, task.id),
    style: parts.style(root, task),
  };
  recordDelivery(path.resolve(input.root), task.id, ready.learnings);
  const taskJson = input.json ? await taskJsonOf(root, task, parts, ready, input.routing) : undefined;
  const named = { milestoneId: milestone.id, milestoneName: milestone.name };
  return { ok: true, state: 'ready', ...named, task, ...ready, taskJson };
}
