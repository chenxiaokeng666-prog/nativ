// Reclaim use case: puts in_progress tasks whose agent stopped back to pending.
import { DEFAULT_STALE_HOURS, claimAgeHours, planStore } from '../modules/plan/index.js';
import { resetAttempts } from '../modules/governance/index.js';
import { Refused, refused, editPlan, emitTaskEvent, recordOverride } from './task-shared.js';

export interface ReclaimInput {
  taskId?: string;
  root: string;
  /** Claims at least this many hours old are abandoned (default 4). */
  olderThan?: number;
  dryRun?: boolean;
  /** Reclaim a named task even though its claim is fresh; the caller checks who may. */
  force?: boolean;
}

export interface ReclaimedTask { id: string; claimedBy?: string; ageHours: number | null }

export interface ReclaimData {
  ok: true;
  dryRun: boolean;
  olderThanHours: number;
  reclaimed: ReclaimedTask[];
  /** in_progress tasks with no claim time (started before claims existed): reclaim them by id. */
  unknownAge: string[];
}

export type ReclaimResult = ReclaimData | Refused;

const round = (h: number | null) => (h === null ? null : Math.round(h * 10) / 10);

/** `forceAllowed` is asked only after the hours check, as the CLI always did. */
export async function reclaimTasks(
  input: ReclaimInput,
  deps: { forceAllowed: () => boolean },
): Promise<ReclaimResult> {
  const { taskId, root: targetDir } = input;
  const hours = input.olderThan ?? DEFAULT_STALE_HOURS;
  if (!Number.isFinite(hours) || hours <= 0) {
    return refused('bad_hours', '--older-than must be a positive number of hours');
  }
  if (input.force && !deps.forceAllowed()) return refused('headless', 'A person must run this.');
  const reclaimed: ReclaimedTask[] = [];
  const unknownAge: string[] = [];
  let error = null as string | null;
  let planRead = false as boolean;

  await editPlan(targetDir, (plan, ctx) => {
    planRead = true;
    const now = Date.now();
    const inProgress = plan.milestones.flatMap((m) => m.tasks).filter((t) => t.status === 'in_progress');
    if (taskId && !inProgress.some((t) => t.id === taskId)) {
      error = `Task [${taskId}] is not in_progress, so there is nothing to reclaim.`;
    }
    for (const t of inProgress) {
      if (error || (taskId && t.id !== taskId)) continue;
      const age = claimAgeHours(t, now);
      const stale = age !== null && age >= hours;
      if (!taskId && age === null) {
        unknownAge.push(t.id);
        continue;
      }
      if (!stale && !(taskId && age === null) && !input.force) {
        if (taskId) {
          const by = t.claimedBy ? ` by ${t.claimedBy}` : '';
          error = `Task [${t.id}] was claimed${by} ${round(age)}h ago; its agent may still be working. ` +
            'A human can pass --force.';
        }
        continue;
      }
      reclaimed.push({ id: t.id, ...(t.claimedBy ? { claimedBy: t.claimedBy } : {}), ageHours: round(age) });
      if (input.dryRun) continue;
      if (input.force && !stale && !(taskId && age === null)) recordOverride(t, 'reclaim --force', targetDir);
      t.status = 'pending';
      delete t.claimedBy;
      delete t.claimedAt;
    }
    if (error || input.dryRun || !reclaimed.length) ctx.abort();
  });

  if (!planRead) return refused('no_plan', `No readable plan at ${planStore.planStorePath(targetDir)}`);
  if (error) return refused('refused', error);
  if (!input.dryRun) {
    for (const r of reclaimed) {
      resetAttempts(targetDir, r.id);
      emitTaskEvent(targetDir, r.id, 'reclaim');
    }
  }
  return { ok: true, dryRun: Boolean(input.dryRun), olderThanHours: hours, reclaimed, unknownAge };
}
