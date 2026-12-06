import fs from 'node:fs';
import { resolveState, statePath } from '../modules/state/index.js';
import path from 'node:path';
import { withFileLockSync, writeJsonAtomicSync } from './lock-manager.js';
import { parseJsonLoose } from './json-loose.js';
import { humanOnlyRelease } from './attempts.js';
import { editPlanDirect, isRefusal, ownerHeld } from './plan-changes.js';
import { ownerHoldsTask } from './review/hard-rules.js';
import { indexPlan } from './plan-change-checks.js';
import { appendDigest } from './review-digest.js';
import type { Decider } from './decider.js';
import type { EscalationRecord, MasterPlan, MasterPlanTask } from '../scanner/types.js';

/** nativ · Architect escalation resolve, recorded in the digest with undo (agent-approvals.md). */

export interface ResolveEscalationInput {
  escalationId: string;
  notes?: string;
  release?: boolean;
}

export interface ResolveRefusal { ok: false; message: string }
export interface ResolveDone { ok: true; escalation: EscalationRecord; released: boolean }

// Claimed: the architect role is self-declared, so the digest says so.
const ARCHITECT_DECIDER = {
  kind: 'agent', role: 'architect', provider: 'cli', model: 'unknown', claimed: true,
} as Decider;

const refuse = (message: string): ResolveRefusal => ({ ok: false, message });

function readPlan(root: string): MasterPlan | null {
  try {
    const plan = parseJsonLoose<MasterPlan>(fs.readFileSync(statePath(resolveState(root), 'plan'), 'utf8'));
    return plan && Array.isArray(plan.milestones) ? plan : null;
  } catch {
    return null;
  }
}

function releaseGuard(root: string, taskId: string): string | null {
  const plan = readPlan(root);
  const task: MasterPlanTask | undefined = plan ? indexPlan(plan).live.get(taskId) : undefined;
  if (!task) return `No task ${taskId} in the plan.`;
  if (ownerHoldsTask(root, taskId)) return ownerHeld(taskId);
  const me = process.env.NATIV_AGENT_ID;
  if (me && task.claimedBy === me) return `${taskId} is claimed by you, so you cannot release it.`;
  if (task.status !== 'blocked') return `${taskId} is ${task.status}, not blocked, so it cannot be released.`;
  if (humanOnlyRelease(root, taskId)) return `${taskId} used its attempts; only a person may release it.`;
  return null;
}

function guard(root: string, input: ResolveEscalationInput, rec?: EscalationRecord): string | null {
  if (process.env.NATIV_RUN_ID) return 'A queue runner child is never the architect, so it cannot resolve.';
  if (!input.notes?.trim()) return 'Resolving an escalation needs --notes.';
  if (!rec) return `No escalation ${input.escalationId}.`;
  if (rec.status !== 'pending_review') return `${rec.id} is ${rec.status}, not pending review.`;
  return input.release ? releaseGuard(root, rec.taskId) : null;
}

function taskStatus(root: string, taskId: string): string | undefined {
  const plan = readPlan(root);
  return plan ? indexPlan(plan).live.get(taskId)?.status : undefined;
}

/** Resolves under the escalation lock; returns what undo restores. */
interface Saved { before: object; raw: string; file: string }

function markResolved(root: string, input: ResolveEscalationInput): [ResolveDone | ResolveRefusal, Saved] {
  const file = statePath(resolveState(root), 'escalations');
  if (!fs.existsSync(file)) return [refuse('No escalation file.'), {} as Saved];
  return withFileLockSync(file, () => {
    const doc = parseJsonLoose<{ escalations?: EscalationRecord[] }>(fs.readFileSync(file, 'utf8'));
    const rec = doc?.escalations?.find((e) => e.id === input.escalationId);
    const blocked = guard(root, input, rec);
    if (blocked || !rec) return [refuse(blocked ?? 'No escalation.'), {} as Saved];
    const raw = fs.readFileSync(file, 'utf8');
    const before = {
      status: rec.status, ...(rec.resolutionNotes !== undefined ? { resolutionNotes: rec.resolutionNotes } : {}),
      taskStatus: taskStatus(root, rec.taskId),
    };
    rec.status = 'resolved';
    rec.resolutionNotes = input.notes!.trim();
    rec.resolvedAt = new Date().toISOString();
    writeJsonAtomicSync(file, { ...doc, lastUpdated: rec.resolvedAt });
    return [{ ok: true, escalation: rec, released: false }, { before, raw, file }];
  });
}

export function resolveEscalation(root: string, input: ResolveEscalationInput): ResolveDone | ResolveRefusal {
  const [out, saved] = markResolved(root, input);
  if (!out.ok) return out;
  const rec = out.escalation;
  if (input.release) {
    const note = rec.resolutionNotes;
    const old = readPlan(root) ? indexPlan(readPlan(root)!).live.get(rec.taskId)?.notes : undefined;
    const line = `Resolved ${rec.id}: ${note}`;
    const notes = old?.trim() ? `${old}\n${line}` : line;
    const edit = editPlanDirect(root, { taskId: rec.taskId, release: true, notes, reason: note });
    if (isRefusal(edit)) {
      fs.writeFileSync(saved.file, saved.raw);
      return refuse(`Not resolved: the release was refused. ${edit.message}`);
    }
    out.released = true;
  }
  appendDigest(root, {
    kind: 'escalation', ref: rec.id, taskId: rec.taskId, decision: 'applied', decider: ARCHITECT_DECIDER,
    summary: `Architect resolved ${rec.id}${out.released ? ' and released ' + rec.taskId : ''}: ${rec.resolutionNotes}`,
    undo: { before: saved.before },
  });
  return out;
}
