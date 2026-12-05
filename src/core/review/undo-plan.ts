import { checkPlanChange, indexPlan } from '../plan-change-checks.js';
import type { DigestEntry } from '../review-digest.js';
import type { MasterPlan, MasterPlanTask } from '../../scanner/types.js';
import { aiFile, backToProposed, editPlan, editRecords, type Json } from './undo.js';

/** nativ · Undo of plan-change digest entries (design/agent-approvals.md#undo). */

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
    const kept = [...new Set([...task.dependencies.filter((d) => !added.includes(d)), ...removed])];
    // The saved list restores the exact order and any no-op adds or removes.
    task.dependencies = Array.isArray(before.dependencies) ? [...before.dependencies] : kept;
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

function restoreTimeout(task: MasterPlanTask, before: Json): void {
  if (typeof before.verifyTimeoutMs === 'number') task.verifyTimeoutMs = before.verifyTimeoutMs;
  else delete task.verifyTimeoutMs;
}

function restoreCommand(task: MasterPlanTask, before: Json): void {
  if (typeof before.verificationCommand === 'string') task.verificationCommand = before.verificationCommand;
}

function restoreRetires(task: MasterPlanTask, before: Json): void {
  if (Array.isArray(before.retiresTests)) task.retiresTests = [...before.retiresTests];
  else delete task.retiresTests;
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
  if (c.release && task.status !== 'pending') return `${task.id} is ${task.status}, not pending.`;
  if (c.notes !== undefined && task.notes !== c.notes) return `The notes of ${task.id} changed since.`;
  if (c.verifyTimeoutMs !== undefined && task.verifyTimeoutMs !== c.verifyTimeoutMs) {
    return `The gate time limit of ${task.id} changed since.`;
  }
  if (c.verificationCommand !== undefined && task.verificationCommand !== c.verificationCommand) {
    return `The verification command of ${task.id} changed since.`;
  }
  if (c.retiresTests !== undefined && ['completed', 'dropped'].includes(task.status)) {
    return `${task.id} is ${task.status}.`;
  }
  const refusal = revertLists(plan, task, rec, before);
  if (refusal) return refusal;
  if (c.notes !== undefined || c.release) restoreNotes(task, before);
  if (c.retiresTests !== undefined) restoreRetires(task, before);
  if (c.verifyTimeoutMs !== undefined) restoreTimeout(task, before);
  if (c.verificationCommand !== undefined) restoreCommand(task, before);
  if (c.release) task.status = 'blocked';
  return null;
}

export function planChange(root: string, entry: DigestEntry, before: Json): string | null {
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
