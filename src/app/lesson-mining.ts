import { readEvents } from '../modules/insights/index.js';
import { mineLessons } from '../modules/learning/index.js';
import { pruneWithRollup } from '../modules/gate/index.js';
import type { MasterPlan } from '../modules/state/index.js';

/** Mines lessons from the event log, then prunes it; a mining failure never stops the prune. */
export function mineThenPrune(root: string, plan: MasterPlan): string[] {
  const tasks = plan.milestones.flatMap((m) =>
    m.tasks.map((t) => ({ id: t.id, targetFiles: t.targetFiles ?? [] })));
  try {
    mineLessons(root, tasks, readEvents(root).events);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`lesson mining skipped: ${message}; the next prune retries\n`);
  }
  return pruneWithRollup(root, plan);
}
