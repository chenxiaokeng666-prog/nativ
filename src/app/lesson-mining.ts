import { readEvents } from '../modules/insights/index.js';
import { mineLessons } from '../modules/learning/index.js';
import { pruneWithRollup } from '../modules/gate/index.js';
import type { MasterPlan } from '../modules/state/index.js';
import { draftAfterMining, type Complete } from './lesson-draft.js';

function reportFailure(what: string, err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`${what}: ${message}; the next prune retries\n`);
}

/**
 * Mines lessons from the event log, then prunes it; a mining or drafting failure
 * never stops the prune. Drafting runs in the background when `complete` is given.
 */
export function mineThenPrune(root: string, plan: MasterPlan, complete?: Complete): string[] {
  const tasks = plan.milestones.flatMap((m) =>
    m.tasks.map((t) => ({ id: t.id, targetFiles: t.targetFiles ?? [] })));
  try {
    const store = mineLessons(root, tasks, readEvents(root).events);
    if (complete) {
      const taskFiles = new Map(tasks.map((t) => [t.id, t.targetFiles]));
      draftAfterMining(root, store, taskFiles, complete)
        .catch((err) => reportFailure('lesson drafting skipped', err));
    }
  } catch (err) {
    reportFailure('lesson mining skipped', err);
  }
  return pruneWithRollup(root, plan);
}
