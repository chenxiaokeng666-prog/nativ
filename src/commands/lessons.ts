import path from 'node:path';
import { resolveMainRoot } from '../core/root-resolver.js';
import { loadPlan } from '../core/lock-manager.js';
import { planStore } from '../modules/plan/index.js';
import { mineLessons } from '../core/lessons/miner.js';

/** Mines recent work into lesson candidates; returns how many are open. */
export function lessonsMine(targetDirArg?: string): number {
  const root = resolveMainRoot(path.resolve(targetDirArg || process.cwd()));
  const plan = loadPlan(planStore.planStorePath(root));
  if (!plan) throw new Error('No master plan found; run nativ init first.');
  const tasks = plan.milestones.flatMap((m) =>
    m.tasks.map((t) => ({ id: t.id, targetFiles: t.targetFiles ?? [] })));
  const store = mineLessons(root, tasks);
  return store.candidates.filter((c) => c.status === 'open').length;
}
