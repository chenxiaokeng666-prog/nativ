import fs from 'node:fs';
import path from 'node:path';
import { withFileLockSync, withPlanLockSync, writeJsonAtomicSync } from './lock-manager.js';
import { parseJsonLoose } from './enforcement.js';
import { HIDDEN_AND_NEWLINE } from './learnings.js';
import { resolvePerson } from './identity.js';
import { humanOnlyRelease, resetAttempts } from './attempts.js';
import {
  deciderLabel, deciderVia, personFromBy, proposerFromEnv,
  type DecidedVia, type Decider, type Proposer, type ReviewState,
} from './decider.js';
import { isSettled, settleMilestone } from './plan-status.js';
import { checkPlanChange, indexPlan } from './plan-change-checks.js';
import { ownerHoldsTask } from './review/hard-rules.js';
import { appendDigest } from './review-digest.js';
import { CircuitBreaker } from '../governor/circuit-breaker.js';
import { closeEscalationsForTask } from '../governor/store.js';
import type { MasterPlan, MasterPlanTask } from '../scanner/types.js';

/** nativ · Proposed plan changes in `.ai/plan_changes.json`; only a human decides them.
 * Approval re-checks the live plan under the plan lock before applying. */

export { checkPlanChange };

export const PLAN_CHANGE_STATUSES = ['proposed', 'approved', 'rejected', 'applied'] as const;
export type PlanChangeStatus = (typeof PLAN_CHANGE_STATUSES)[number];
export type PlanChangeDecision = 'approved' | 'rejected';

export interface PlanChangeBody {
  addDependencies?: string[];
  removeDependencies?: string[];
  addTargetFiles?: string[];
  notes?: string;
  release?: true;
  drop?: { reason: string; replacedBy?: string };
}

export type PlanChangeRefusalCode =
  | 'CHANGE_NOT_FOUND' | 'CHANGE_ALREADY_DECIDED' | 'CHANGE_EDITED'
  | 'CHANGE_REFUSED' | 'PLAN_CHANGES_UNREADABLE' | 'PLAN_UNREADABLE';

/** Why a propose or decide did nothing; the code is stable, the message is for people. */
export interface PlanChangeRefusal { code: PlanChangeRefusalCode; message: string }

const refuse = (code: PlanChangeRefusalCode, message: string): PlanChangeRefusal => ({ code, message });

export const isRefusal = (v: unknown): v is PlanChangeRefusal =>
  !!v && typeof v === 'object' && 'code' in v && 'message' in v;

export interface Rewire { taskId: string; from: string; to: string }

export interface PlanChange {
  id: string;
  status: PlanChangeStatus;
  taskId: string;
  change: PlanChangeBody;
  reason: string;
  fromTask?: string;
  proposedBy?: string;
  createdAt: string;
  decidedAt?: string;
  decidedBy?: string;
  decidedVia?: DecidedVia;
  proposer?: Proposer;
  decider?: Decider;
  review?: ReviewState;
  decisionNote?: string;
  effects?: { rewired: Rewire[] };
}

export interface ProposePlanChangeInput {
  taskId: string;
  addDependencies?: string[];
  removeDependencies?: string[];
  addTargetFiles?: string[];
  notes?: string;
  release?: boolean;
  drop?: { reason?: string; replacedBy?: string };
  reason: string;
  fromTask?: string;
  by?: string;
  /** Stored as the proposer instead of the environment's; only its four id fields are kept. */
  proposer?: Proposer;
}

const MAX_REASON = 500;
const MAX_NOTES = 2000;
const MAX_ID = 64;
const MAX_PATH = 260;
const MAX_PENDING = 50;
export function planChangesPath(root: string): string {
  return path.join(root, '.ai', 'plan_changes.json');
}

const planPath = (root: string): string => path.join(root, '.ai', 'master_plan.json');

// Hidden characters become a space; notes keep newlines and drop other hidden ones.
function hiddenReplacement(c: string, keepNewlines: boolean): string {
  if (!keepNewlines) return ' ';
  return c === '\n' ? c : '';
}

function clean(text: string | undefined, max: number, keepNewlines = false): string | undefined {
  if (typeof text !== 'string') return undefined;
  const t = text.replace(HIDDEN_AND_NEWLINE, (c) => hiddenReplacement(c, keepNewlines)).trim();
  return t ? t.slice(0, max) : undefined;
}

const isIds = (v: unknown): boolean => v === undefined || (Array.isArray(v) && v.every((x) => typeof x === 'string'));

function isPlanChange(r: unknown): r is PlanChange {
  if (!r || typeof r !== 'object') return false;
  const c = r as PlanChange;
  if (typeof c.id !== 'string' || typeof c.taskId !== 'string' || typeof c.reason !== 'string') return false;
  if (!(PLAN_CHANGE_STATUSES as readonly string[]).includes(c.status)) return false;
  const b = c.change;
  if (!b || typeof b !== 'object' || !isIds(b.addDependencies) || !isIds(b.removeDependencies)
    || !isIds(b.addTargetFiles)) return false;
  return !b.drop || typeof b.drop.reason === 'string';
}

interface RawFile { doc: Record<string, unknown>; records: unknown[]; corrupt: boolean }

function readRaw(root: string): RawFile {
  const fresh = (corrupt = false): RawFile => ({ doc: { version: '1.0.0' }, records: [], corrupt });
  let raw: string;
  try {
    raw = fs.readFileSync(planChangesPath(root), 'utf8');
  } catch {
    return fresh();
  }
  if (!raw.trim()) return fresh();
  try {
    const doc = parseJsonLoose<Record<string, unknown>>(raw);
    if (!doc || typeof doc !== 'object' || !Array.isArray(doc.changes)) return fresh(true);
    return { doc, records: doc.changes as unknown[], corrupt: false };
  } catch {
    return fresh(true);
  }
}

export function loadPlanChanges(root: string): { changes: PlanChange[]; unreadable: boolean } {
  const { records, corrupt } = readRaw(root);
  return { changes: records.filter(isPlanChange), unreadable: corrupt };
}

export function listPlanChanges(
  root: string, f: { status?: PlanChangeStatus; taskId?: string } = {},
): PlanChange[] {
  return loadPlanChanges(root).changes.filter(
    (c) => (!f.status || c.status === f.status) && (!f.taskId || c.taskId === f.taskId),
  );
}

/** Runs `fn` under the changes lock; it returns its result and whether the file must be written. */
function mutateChanges<T>(
  root: string, fn: (records: unknown[]) => [T, boolean],
): T | PlanChangeRefusal {
  const file = planChangesPath(root);
  return withFileLockSync(file, () => {
    const { doc, records, corrupt } = readRaw(root);
    if (corrupt) {
      return refuse(
        'PLAN_CHANGES_UNREADABLE',
        `${path.relative(root, file)} cannot be read, so nothing was changed. Fix or move it.`,
      );
    }
    const [result, write] = fn(records);
    const updatedAt = new Date().toISOString();
    if (write) writeJsonAtomicSync(file, { ...doc, version: '1.0.0', updatedAt, changes: records });
    return result;
  });
}

function nextId(records: unknown[]): string {
  const max = records.reduce<number>((m, r) => {
    const id = r && typeof r === 'object' ? (r as { id?: unknown }).id : undefined;
    return Math.max(m, Number(typeof id === 'string' ? /^pc-(\d+)$/.exec(id)?.[1] ?? 0 : 0));
  }, 0);
  return `pc-${String(max + 1).padStart(2, '0')}`;
}

/** What the human reviews; a decision applies only if the record still matches it. */
export function changeContent(r: Pick<PlanChange, 'taskId' | 'change' | 'reason'>): string {
  return JSON.stringify([r.taskId, r.change, r.reason]);
}

function cleanIds(ids: string[] | undefined): string[] | undefined {
  const out = [...new Set((ids ?? []).map((i) => clean(i, MAX_ID)).filter((i): i is string => !!i))];
  return out.length ? out : undefined;
}

function cleanPaths(paths: string[] | undefined): string[] | undefined {
  const fixed = (paths ?? []).map((p) => clean(p, MAX_PATH)?.replaceAll('\\', '/'));
  const out = [...new Set(fixed.filter((p): p is string => !!p))];
  return out.length ? out : undefined;
}

function buildBody(input: ProposePlanChangeInput): PlanChangeBody | PlanChangeRefusal {
  const no = (m: string) => refuse('CHANGE_REFUSED', m);
  const add = cleanIds(input.addDependencies);
  const remove = cleanIds(input.removeDependencies);
  const files = cleanPaths(input.addTargetFiles);
  const notes = clean(input.notes, MAX_NOTES, true);
  if (input.drop) {
    const others = add || remove || files || notes !== undefined || input.release;
    if (others) return no('--drop excludes every other change option.');
    const reason = clean(input.drop.reason, MAX_REASON);
    if (!reason) return no('A drop needs a reason.');
    const replacedBy = clean(input.drop.replacedBy, MAX_ID);
    return { drop: { reason, ...(replacedBy ? { replacedBy } : {}) } };
  }
  const body: PlanChangeBody = {
    ...(add ? { addDependencies: add } : {}),
    ...(remove ? { removeDependencies: remove } : {}),
    ...(files ? { addTargetFiles: files } : {}),
    ...(notes !== undefined ? { notes } : {}),
    ...(input.release ? { release: true as const } : {}),
  };
  return Object.keys(body).length ? body : no('A plan change needs at least one change.');
}

/** Same dependency, file, release and drop parts; notes count only for a notes-only change. */
function equivalentKey(c: PlanChangeBody): string {
  const sorted = (a?: string[]) => (a ? [...a].sort() : []);
  return JSON.stringify([
    sorted(c.addDependencies), sorted(c.removeDependencies), sorted(c.addTargetFiles),
    !!c.release, c.drop ? [c.drop.reason, c.drop.replacedBy ?? ''] : null,
    Object.keys(c).every((k) => k === 'notes') ? c.notes : null,
  ]);
}

function explicitProposer(p: Proposer): Proposer | undefined {
  return proposerFromEnv({
    NATIV_ROLE: p.role, NATIV_AGENT_ID: p.agentId, NATIV_RUN_ID: p.runId, NATIV_TASK_ID: p.taskId,
  });
}

export function proposePlanChange(root: string, input: ProposePlanChangeInput): PlanChange | PlanChangeRefusal {
  const no = (m: string) => refuse('CHANGE_REFUSED', m);
  const taskId = clean(input.taskId, MAX_ID);
  const reason = clean(input.reason, MAX_REASON);
  if (!taskId) return no('A plan change needs a task id.');
  if (!reason) return no('A plan change needs a reason.');
  const change = buildBody(input);
  if (isRefusal(change)) return change;
  const plan = readPlan(root);
  if (isRefusal(plan)) return plan;
  const verdict = checkPlanChange(plan, taskId, change);
  if (typeof verdict === 'string') return no(verdict);
  const fromTask = clean(input.fromTask, MAX_ID);
  const proposedBy = clean(input.by ?? process.env.NATIV_AGENT_ID ?? process.env.NATIV_ROLE, MAX_ID);
  const proposer = input.proposer ? explicitProposer(input.proposer) : proposerFromEnv();
  return mutateChanges<PlanChange | PlanChangeRefusal>(root, (records) => {
    const open = records.filter((r): r is PlanChange => isPlanChange(r) && r.status === 'proposed');
    if (open.length >= MAX_PENDING) return [no(`${open.length} plan changes already wait for a decision.`), false];
    const same = equivalentKey(change);
    const dup = open.find((r) => r.taskId === taskId && equivalentKey(r.change) === same);
    if (dup) return [no(`An equivalent change is already proposed: ${dup.id}.`), false];
    const item: PlanChange = {
      id: nextId(records), status: 'proposed', taskId, change, reason,
      ...(fromTask ? { fromTask } : {}), ...(proposedBy ? { proposedBy } : {}),
      ...(proposer ? { proposer } : {}),
      createdAt: new Date().toISOString(),
    };
    records.push(item);
    return [item, true];
  });
}

const unreadablePlan = (): PlanChangeRefusal =>
  refuse('PLAN_UNREADABLE', 'The plan (.ai/master_plan.json) cannot be read.');

function readPlan(root: string): MasterPlan | PlanChangeRefusal {
  try {
    const plan = parseJsonLoose<MasterPlan>(fs.readFileSync(planPath(root), 'utf8'));
    if (plan && Array.isArray(plan.milestones)) return plan;
  } catch { /* reported below */ }
  return unreadablePlan();
}

/** True when a crash left the plan changed but the record proposed. */
function inEffect(task: MasterPlanTask | undefined, r: PlanChange): boolean {
  const c = r.change;
  if (!task) return false;
  if (c.drop) return task.status === 'dropped' && task.drop?.changeId === r.id;
  if (c.release && task.status !== 'pending') return false;
  if (c.notes !== undefined && task.notes !== c.notes) return false;
  if (!(c.addTargetFiles ?? []).every((f) => task.targetFiles.includes(f))) return false;
  if (!(c.addDependencies ?? []).every((d) => task.dependencies.includes(d))) return false;
  return !(c.removeDependencies ?? []).some((d) => task.dependencies.includes(d));
}

function unclaim(task: MasterPlanTask): void {
  delete task.claimedBy;
  delete task.claimedAt;
}

function applyChange(plan: MasterPlan, r: PlanChange, rewired: Rewire[]): void {
  const c = r.change;
  const milestone = plan.milestones.find((m) => m.tasks.some((t) => t.id === r.taskId))!;
  const task = milestone.tasks.find((t) => t.id === r.taskId)!;
  const remove = new Set(c.removeDependencies ?? []);
  task.dependencies = [...new Set([...task.dependencies.filter((d) => !remove.has(d)), ...(c.addDependencies ?? [])])];
  task.targetFiles = [...new Set([...task.targetFiles, ...(c.addTargetFiles ?? [])])];
  if (c.notes !== undefined) task.notes = c.notes;
  if (c.release) {
    task.status = 'pending';
    if (c.notes === undefined) task.notes = `Released by plan change ${r.id}`;
    unclaim(task);
  }
  if (!c.drop) return;
  const at = new Date().toISOString();
  task.status = 'dropped';
  const replacedBy = c.drop.replacedBy;
  task.drop = { reason: c.drop.reason, ...(replacedBy ? { replacedBy } : {}), changeId: r.id, at };
  unclaim(task);
  const byId = new Map(plan.milestones.flatMap((m) => m.tasks.map((t) => [t.id, t] as const)));
  for (const w of rewired) {
    const t = byId.get(w.taskId)!;
    t.dependencies = [...new Set(t.dependencies.map((d) => (d === w.from ? w.to : d)))];
  }
  if (milestone.status !== 'completed' && milestone.tasks.every(isSettled)) settleMilestone(plan, milestone);
}

export interface DecideOptions { note?: string; seen?: string; by?: string; via?: 'cli' | 'studio'; decider?: Decider }

/** Approves or rejects a change; returns a refusal or the updated record. */
export function decidePlanChange(
  root: string, id: string, decision: PlanChangeDecision, opts: DecideOptions = {},
): PlanChange | PlanChangeRefusal {
  const result = mutateChanges<PlanChange | PlanChangeRefusal>(root, (records) => {
    const r = records.find((x): x is PlanChange => isPlanChange(x) && x.id === id);
    if (!r) return [refuse('CHANGE_NOT_FOUND', `No plan change ${id}.`), false];
    if (r.status !== 'proposed') return [refuse('CHANGE_ALREADY_DECIDED', `${id} is already ${r.status}.`), false];
    if (opts.seen !== undefined && opts.seen !== changeContent(r)) {
      const edited = `${id} was edited while you were reviewing it. Nothing was decided; look again.`;
      return [refuse('CHANGE_EDITED', edited), false];
    }
    const blocked = agentRefusal(root, r, opts.decider);
    if (blocked) return [blocked, false];
    if (decision === 'approved') {
      const refusal = approveInPlan(root, r);
      if (refusal) return [refusal, false];
    }
    stamp(root, r, decision, opts);
    return [r, true];
  });
  if (!isRefusal(result) && result.status === 'approved') afterApprove(root, result);
  return result;
}

/** A non-person decider may not touch held records or tasks only a person may release. */
function agentRefusal(root: string, r: PlanChange, decider?: Decider): PlanChangeRefusal | null {
  if (!decider || decider.kind === 'person') return null;
  if (r.review?.held) return refuse('CHANGE_REFUSED', `${r.id} is held for the owner.`);
  const onlyNotes = Object.keys(r.change).every((k) => k === 'notes');
  if (onlyNotes || !humanOnlyRelease(root, r.taskId)) return null;
  return refuse('CHANGE_REFUSED', `${r.taskId} used its attempts; only a person may change it.`);
}

function approveInPlan(root: string, r: PlanChange): PlanChangeRefusal | null {
  const out = withPlanLockSync(planPath(root), (plan, ctx) => {
    const task = indexPlan(plan).live.get(r.taskId);
    if (inEffect(task, r)) {
      ctx.abort();
      return { refusal: null };
    }
    const verdict = checkPlanChange(plan, r.taskId, r.change);
    if (typeof verdict === 'string') {
      ctx.abort();
      return { refusal: refuse('CHANGE_REFUSED', verdict) };
    }
    applyChange(plan, r, verdict.rewired);
    if (r.change.drop) r.effects = { rewired: verdict.rewired };
    return { refusal: null };
  });
  return out ? out.refusal : unreadablePlan();
}

function stamp(root: string, r: PlanChange, decision: PlanChangeDecision, opts: DecideOptions): void {
  r.status = decision;
  r.decidedAt = new Date().toISOString();
  const given = opts.decider ?? personFromBy(opts.by, opts.via);
  const who: Decider = given ?? { kind: 'person', name: resolvePerson(root) ?? undefined, via: opts.via ?? 'cli' };
  const by = who.kind === 'person' && !who.name ? undefined : clean(deciderLabel(who), MAX_ID);
  r.decider = who;
  if (by) r.decidedBy = by;
  if (opts.via || opts.decider) r.decidedVia = deciderVia(who);
  const note = clean(opts.note, MAX_REASON);
  if (note) r.decisionNote = note;
}

/** Side effects outside the plan, run after both locks are released. */
function afterApprove(root: string, r: PlanChange): void {
  if (r.change.release) CircuitBreaker.recordSuccess(root, r.taskId);
  // Only a person's release clears the gate attempts; an agent release keeps the count.
  if (r.change.release && r.decider?.kind === 'person') resetAttempts(root, r.taskId);
  if (r.change.drop) closeEscalationsForTask(root, r.taskId, `Closed: task dropped by ${r.id}`);
  if (r.change.release) closeEscalationsForTask(root, r.taskId, `Closed: task released by ${r.id}`);
}

export interface EditPlanInput {
  taskId: string;
  addDependencies?: string[];
  removeDependencies?: string[];
  setDependencies?: string[];
  addTargetFiles?: string[];
  notes?: string;
  release?: boolean;
  reason?: string;
}

// Claimed: the architect role is self-declared, so the digest says so.
const ARCHITECT_DECIDER: Decider = {
  kind: 'agent', role: 'architect', provider: 'cli', model: 'unknown', claimed: true,
};
const ARCHITECT_PARTY: Proposer = { role: 'architect', direct: true };

export const ownerHeld = (id: string): string =>
  `${id} has an escalation only the owner can decide, so ask the owner.`;

function editGuard(root: string, input: EditPlanInput, task?: MasterPlanTask): string | null {
  if (process.env.NATIV_RUN_ID) return 'A queue runner child is never the architect, so it cannot edit the plan.';
  if (!clean(input.reason, MAX_REASON)) return 'A plan edit needs a reason.';
  if (!task) return `No task ${input.taskId} in the plan.`;
  const me = process.env.NATIV_AGENT_ID;
  if (me && task.claimedBy === me) return `${task.id} is claimed by you, so you cannot edit it.`;
  const widens = input.release || (input.addTargetFiles?.length ?? 0) > 0;
  if (widens && ownerHoldsTask(root, task.id)) return ownerHeld(task.id);
  if (!input.release) return null;
  if (task.status !== 'blocked') return `${task.id} is ${task.status}, not blocked, so it cannot be released.`;
  if (humanOnlyRelease(root, task.id)) return `${task.id} used its attempts; only a person may release it.`;
  return null;
}

function setDepsBody(input: EditPlanInput, task: MasterPlanTask): EditPlanInput {
  if (!input.setDependencies) return input;
  const want = cleanIds(input.setDependencies) ?? [];
  return {
    ...input,
    addDependencies: want.filter((d) => !task.dependencies.includes(d)),
    removeDependencies: task.dependencies.filter((d) => !want.includes(d)),
  };
}

/** Architect edit: same checks and apply as an approved change, recorded as applied in the digest. */
export function editPlanDirect(root: string, raw: EditPlanInput): PlanChange | PlanChangeRefusal {
  const plan = readPlan(root);
  if (isRefusal(plan)) return plan;
  const taskId = clean(raw.taskId, MAX_ID) ?? '';
  const first = indexPlan(plan).live.get(taskId);
  const guard = editGuard(root, raw, first);
  if (guard) return refuse('CHANGE_REFUSED', guard);
  const change = buildBody({ ...setDepsBody(raw, first!), taskId, reason: raw.reason ?? '' });
  if (isRefusal(change)) return change;
  const reason = clean(raw.reason, MAX_REASON)!;
  let before: Record<string, unknown> = {};
  const result = mutateChanges<PlanChange | PlanChangeRefusal>(root, (records) => {
    const at = new Date().toISOString();
    const item: PlanChange = {
      id: nextId(records), status: 'applied', taskId, change, reason, proposer: ARCHITECT_PARTY,
      decider: ARCHITECT_DECIDER, decidedVia: 'cli', decidedBy: 'architect', createdAt: at, decidedAt: at,
    };
    const out = applyEdit(root, item);
    if (isRefusal(out)) return [out, false];
    before = out;
    records.push(item);
    return [item, true];
  });
  if (isRefusal(result)) return result;
  if (change.release) CircuitBreaker.recordSuccess(root, taskId);
  if (change.release) closeEscalationsForTask(root, taskId, `Closed: task released by ${result.id}`);
  appendDigest(root, {
    kind: 'plan_change', ref: result.id, taskId, decision: 'applied', decider: ARCHITECT_DECIDER,
    summary: `Architect edited ${taskId}: ${reason}`, undo: { before },
  });
  return result;
}

/** Checks and applies under the plan lock; returns what undo restores. */
function applyEdit(root: string, item: PlanChange): Record<string, unknown> | PlanChangeRefusal {
  const out = withPlanLockSync(planPath(root), (plan, ctx) => {
    const task = indexPlan(plan).live.get(item.taskId);
    const verdict = checkPlanChange(plan, item.taskId, item.change);
    if (typeof verdict === 'string' || !task) {
      ctx.abort();
      return refuse('CHANGE_REFUSED', typeof verdict === 'string' ? verdict : `No task ${item.taskId}.`);
    }
    const before = {
      ...(task.notes !== undefined ? { notes: task.notes } : {}), targetFiles: [...task.targetFiles],
      dependencies: [...task.dependencies],
    };
    applyChange(plan, item, verdict.rewired);
    return before;
  });
  return out ?? unreadablePlan();
}
