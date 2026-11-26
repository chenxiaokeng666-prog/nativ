import fs from 'node:fs';
import path from 'node:path';
import { withFileLockSync, withPlanLockSync, writeJsonAtomicSync } from '../lock-manager.js';
import { parseJsonLoose } from '../enforcement.js';
import { resolvePerson } from '../identity.js';
import { isSettled, settleMilestone } from '../plan-status.js';
import { checkPlanChange, indexPlan } from '../plan-change-checks.js';
import { appendEvent } from '../activity/event-log.js';
import { EVENT_LOG_VERSION } from '../activity/event-types.js';
import { getDigestEntry, markUndone, type DigestEntry, type DigestResult } from '../review-digest.js';
import type { ReviewState } from '../decider.js';
import type { MasterPlan, MasterPlanTask } from '../../scanner/types.js';

/**
 * nativ · Undo of digest entries (design/agent-approvals.md#undo). Locks run record store, plan
 * file, then digest last. Each undoer returns a plain refusal sentence, or null when it applied.
 *
 * `undo.before` shapes written by the deciders:
 * - plan_change: { notes?, status? (task status before a drop), targetFiles? }
 * - style: { applied } (the choice that was applied)
 * - escalation: { target, path, op, value?, applied? } (value absent when the path did not exist)
 */

type Json = Record<string, any>;
type Undoer = (root: string, entry: DigestEntry, before: Json) => string | null;

const OWNER_NOTE = 'Undone by the owner from the review digest';

const planFile = (root: string): string => path.join(root, '.ai', 'master_plan.json');
const aiFile = (root: string, name: string): string => path.join(root, '.ai', name);

function heldReview(prev?: ReviewState): ReviewState {
  const at = new Date().toISOString();
  const base = prev ?? { id: 'undo', at, role: 'owner', model: 'none', verdict: 'human' as const };
  return { ...base, reason: 'undone', held: true };
}

function readDoc(file: string): Json | null {
  try {
    const doc = parseJsonLoose<Json>(fs.readFileSync(file, 'utf8'));
    return doc && typeof doc === 'object' ? doc : null;
  } catch {
    return null;
  }
}

/** Edits the array under `key` while holding the file lock; fn may return a refusal. */
function editRecords(file: string, key: string, fn: (records: Json[]) => string | null): string | null {
  const name = path.basename(file);
  return withFileLockSync(file, () => {
    const doc = readDoc(file);
    if (!doc || !Array.isArray(doc[key])) return `${name} cannot be read, so nothing was changed.`;
    const refusal = fn(doc[key]);
    if (refusal) return refusal;
    writeJsonAtomicSync(file, { ...doc, updatedAt: new Date().toISOString() });
    return null;
  });
}

function editPlan(root: string, fn: (plan: MasterPlan) => string | null): string | null {
  const out = withPlanLockSync(planFile(root), (plan, ctx) => {
    const refusal = fn(plan);
    if (refusal) ctx.abort();
    return refusal;
  });
  return out === null && !fs.existsSync(planFile(root)) ? 'The plan cannot be read.' : out;
}

function backToProposed(rec: Json): void {
  rec.status = 'proposed';
  for (const k of ['decidedAt', 'decidedBy', 'decidedVia', 'decider', 'decisionNote', 'effects']) delete rec[k];
  rec.review = heldReview(rec.review);
}

function lesson(root: string, entry: DigestEntry): string | null {
  return editRecords(aiFile(root, 'learnings.json'), 'learnings', (records) => {
    const rec = records.find((r) => r.id === entry.ref);
    if (!rec) return `Lesson ${entry.ref} no longer exists.`;
    if (rec.status !== entry.decision) return `${entry.ref} is ${rec.status} now, not ${entry.decision}.`;
    backToProposed(rec);
    return null;
  });
}

function style(root: string, entry: DigestEntry, before: Json): string | null {
  return editRecords(aiFile(root, 'code_style.json'), 'decisions', (records) => {
    const rec = records.find((r) => r.rule === entry.ref);
    if (!rec) return `No style decision for ${entry.ref}.`;
    if (before.applied && rec.status !== before.applied) return `${entry.ref} was settled again since.`;
    rec.status = 'pending';
    rec.decidedAt = null;
    for (const k of ['decidedBy', 'decider']) delete rec[k];
    rec.review = heldReview(rec.review);
    return null;
  });
}

function depsRefusal(task: MasterPlanTask): string | null {
  if (['in_progress', 'completed', 'dropped'].includes(task.status)) {
    return `${task.id} is ${task.status}, so its dependencies cannot change back.`;
  }
  return null;
}

function revertLists(plan: MasterPlan, task: MasterPlanTask, rec: Json, before: Json): string | null {
  const c = rec.change;
  const added: string[] = c.addDependencies ?? [];
  const removed: string[] = c.removeDependencies ?? [];
  const files: string[] = c.addTargetFiles ?? [];
  if (added.length || removed.length) {
    const refusal = depsRefusal(task);
    if (refusal) return refusal;
    const back = { addDependencies: removed, removeDependencies: added };
    const verdict = checkPlanChange(plan, task.id, back);
    if (typeof verdict === 'string') return verdict;
    task.dependencies = [...new Set([...task.dependencies.filter((d) => !added.includes(d)), ...removed])];
  }
  if (files.length) {
    if (['in_progress', 'completed'].includes(task.status)) return `${task.id} is ${task.status}.`;
    const kept: string[] = before.targetFiles ?? [];
    task.targetFiles = task.targetFiles.filter((f) => !files.includes(f) || kept.includes(f));
  }
  return null;
}

function restoreNotes(task: MasterPlanTask, before: Json): void {
  if (typeof before.notes === 'string') task.notes = before.notes;
  else delete task.notes;
}

function reopenMilestone(plan: MasterPlan, taskId: string): void {
  const m = plan.milestones.find((x) => x.tasks.some((t) => t.id === taskId));
  if (!m || m.status !== 'completed') return;
  m.status = 'in_progress';
  plan.overallStatus = 'in_progress';
  plan.activeMilestoneId = m.id;
}

function revertDrop(plan: MasterPlan, task: MasterPlanTask, rec: Json, before: Json): string | null {
  if (task.status !== 'dropped' || task.drop?.changeId !== rec.id) {
    return `${task.id} is no longer dropped by ${rec.id}.`;
  }
  task.status = before.status ?? 'pending';
  delete task.drop;
  const byId = new Map(plan.milestones.flatMap((m) => m.tasks.map((t) => [t.id, t] as const)));
  const skipped: string[] = [];
  for (const w of rec.effects?.rewired ?? []) {
    const dependent = byId.get(w.taskId);
    const open = dependent && ['pending', 'blocked'].includes(dependent.status);
    if (!open || !dependent.dependencies.includes(w.to)) skipped.push(w.taskId);
    else dependent.dependencies = dependent.dependencies.map((d) => (d === w.to ? w.from : d));
  }
  if (skipped.length) task.notes = `${task.notes ?? ''} Not restored in: ${skipped.join(', ')}`.trim();
  reopenMilestone(plan, task.id);
  return null;
}

function revertInPlan(plan: MasterPlan, rec: Json, before: Json): string | null {
  const idx = indexPlan(plan);
  const task = idx.live.get(rec.taskId);
  if (!task) {
    const m = idx.archivedIn.get(rec.taskId);
    return m ? `${rec.taskId} is archived in ${m}, so this cannot be undone.` : `No task ${rec.taskId}.`;
  }
  const c = rec.change;
  if (c.drop) return revertDrop(plan, task, rec, before);
  if (c.release) {
    if (task.status !== 'pending') return `${task.id} is ${task.status}, not pending.`;
    task.status = 'blocked';
    restoreNotes(task, before);
    return null;
  }
  if (c.notes !== undefined && task.notes !== c.notes) return `The notes of ${task.id} changed since.`;
  const refusal = revertLists(plan, task, rec, before);
  if (refusal) return refusal;
  if (c.notes !== undefined) restoreNotes(task, before);
  return null;
}

function planChange(root: string, entry: DigestEntry, before: Json): string | null {
  return editRecords(aiFile(root, 'plan_changes.json'), 'changes', (records) => {
    const rec = records.find((r) => r.id === entry.ref);
    if (!rec) return `Plan change ${entry.ref} no longer exists.`;
    if (rec.status !== entry.decision) return `${entry.ref} is ${rec.status} now, not ${entry.decision}.`;
    if (rec.status === 'approved' || rec.status === 'applied') {
      const refusal = editPlan(root, (plan) => revertInPlan(plan, rec, before));
      if (refusal) return refusal;
    }
    backToProposed(rec);
    return null;
  });
}

/** Child of a contract node by key, or by name/path/id inside an array. */
export function childOf(node: any, key: string): any {
  if (Array.isArray(node)) return node.find((i) => [i?.name, i?.path, i?.id].includes(key));
  if (node && typeof node === 'object') return node[key];
  return undefined;
}

function getPath(obj: Json, keys: string[]): unknown {
  return keys.reduce<any>((o, k) => childOf(o, k), obj);
}

function setPath(obj: Json, keys: string[], value: unknown, remove: boolean): void {
  const parent = keys.slice(0, -1).reduce<any>((o, k) => {
    if (!Array.isArray(o)) return (o[k] ??= {});
    return childOf(o, k);
  }, obj);
  const last = keys[keys.length - 1];
  if (!Array.isArray(parent)) {
    if (remove) delete parent[last];
    else parent[last] = value;
    return;
  }
  const at = parent.findIndex((i) => [i?.name, i?.path, i?.id].includes(last));
  if (remove) {
    if (at >= 0) parent.splice(at, 1);
  } else if (at >= 0) parent[at] = value;
  else parent.push(value);
}

function restoreContract(root: string, before: Json): string | null {
  const file = aiFile(root, `${before.target}.json`);
  const keys = String(before.path).split('.');
  return withFileLockSync(file, () => {
    const doc = readDoc(file);
    if (!doc) return `${before.target}.json cannot be read, so nothing was changed.`;
    const now = getPath(doc, keys);
    const drifted = 'applied' in before && JSON.stringify(now) !== JSON.stringify(before.applied);
    if (drifted) return `${before.path} in ${before.target} changed since the patch was applied.`;
    setPath(doc, keys, before.value, !('value' in before));
    writeJsonAtomicSync(file, doc);
    return null;
  });
}

function blockTask(root: string, taskId: string | undefined): string | null {
  if (!taskId) return null;
  return editPlan(root, (plan) => {
    const task = indexPlan(plan).live.get(taskId);
    if (task?.status === 'pending') task.status = 'blocked';
    return null;
  });
}

function taskBusy(root: string, taskId: string | undefined): string | null {
  const plan = taskId ? readDoc(planFile(root)) : null;
  const tasks: MasterPlanTask[] = plan?.milestones?.flatMap((m: Json) => m.tasks) ?? [];
  const task = tasks.find((t) => t.id === taskId);
  if (task && ['in_progress', 'completed'].includes(task.status)) return `${taskId} is ${task.status}.`;
  return null;
}

function escalation(root: string, entry: DigestEntry, before: Json): string | null {
  const plain = before.target === undefined && before.path === undefined;
  if (!plain && (!['db_schema', 'api_contracts'].includes(before.target) || typeof before.path !== 'string')) {
    return 'This entry does not say which contract value to restore.';
  }
  if (before.op === 'RENAME') return 'A renamed contract value cannot be undone here.';
  return editRecords(aiFile(root, 'escalation.json'), 'escalations', (records) => {
    const rec = records.find((r) => r.id === entry.ref);
    if (!rec) return `Escalation ${entry.ref} no longer exists.`;
    const busy = taskBusy(root, rec.taskId);
    if (busy) return busy;
    const refusal = plain ? null : restoreContract(root, before);
    if (refusal) return refusal;
    rec.status = 'pending_review';
    for (const k of ['resolutionNotes', 'resolvedAt']) delete rec[k];
    return blockTask(root, rec.taskId);
  });
}

function taskAdd(root: string, entry: DigestEntry): string | null {
  return editPlan(root, (plan) => {
    const task = indexPlan(plan).live.get(entry.ref);
    if (!task) return `${entry.ref} is no longer in the plan.`;
    if (task.status !== 'pending') return `${entry.ref} is ${task.status}, not pending.`;
    task.status = 'dropped';
    task.drop = { reason: OWNER_NOTE, changeId: entry.id, at: new Date().toISOString() };
    const m = plan.milestones.find((x) => x.tasks.some((t) => t.id === task.id))!;
    if (m.status !== 'completed' && m.tasks.every(isSettled)) settleMilestone(plan, m);
    return null;
  });
}

const UNDOERS: Record<DigestEntry['kind'], Undoer> = {
  lesson: (r, e) => lesson(r, e),
  plan_change: planChange,
  style,
  escalation,
  task_add: (r, e) => taskAdd(r, e),
};

function fail(code: string, error: string): DigestResult<never> {
  return { ok: false, code, error };
}

function logUndo(root: string, entry: DigestEntry): void {
  appendEvent(root, {
    v: EVENT_LOG_VERSION, at: new Date().toISOString(), src: 'cli', lane: { id: 'digest' },
    ...(entry.taskId ? { task: { id: entry.taskId, via: 'command' as const } } : {}),
    kind: 'decision',
    data: { action: 'undo', kind: entry.kind, ref: entry.ref, deciderKind: 'person' },
  });
}

/** Restores the record behind a digest entry; a refusal changes nothing. */
export function undoDigestEntry(root: string, id: string, by?: string): DigestResult<DigestEntry> {
  const found = getDigestEntry(root, id);
  if (!found.ok) return found;
  const entry = found.value;
  if (!entry) return fail('DIGEST_NOT_FOUND', `No digest entry ${id}.`);
  if (entry.undo.status === 'undone') return fail('UNDO_DONE', `${id} was already undone.`);
  if (entry.undo.status !== 'available') return fail('UNDO_UNAVAILABLE', `${id} can no longer be undone.`);
  const before = (entry.undo.before ?? {}) as Json;
  const refusal = UNDOERS[entry.kind](root, entry, before);
  if (refusal) return fail('UNDO_REFUSED', refusal);
  const marked = markUndone(root, id, by ?? resolvePerson(root));
  if (!marked.ok) return marked;
  logUndo(root, entry);
  return { ok: true, value: marked.value ?? entry };
}
