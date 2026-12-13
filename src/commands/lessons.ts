import path from 'node:path';
import { loadPlan, resolveMainRoot } from '../modules/state/index.js';
import { planStore } from '../modules/plan/index.js';
import { readEvents } from '../modules/insights/index.js';
import { completeWithChain } from '../modules/execution/index.js';
import { mineLessons, candidatesFile, loadCandidates } from '../modules/learning/index.js';
import {
  defaultRouteDeps, draftAfterMining, expireLessons, planTasks, routeMined,
} from '../modules/app/index.js';
import type { Complete, RouteDeps } from '../modules/app/index.js';

export interface LessonsMineDeps {
  complete?: Complete;
  routeDeps?: RouteDeps;
}

export interface LessonsMineResult { open: number; drafted: number; filed: number; expired: number }

/** A failed expiry pass is reported on stderr and never stops mining. */
function expireOrReport(root: string): number {
  try {
    return expireLessons(root);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`lesson expiry skipped: ${message}\n`);
    return 0;
  }
}

/** Drafting uses the architect role's configured provider and model. */
function architectComplete(root: string): Complete {
  return async (prompt) => (await completeWithChain('architect', root, { prompt })).text;
}

/** Mines recent work, drafts lessons and files architect and human routes. */
export async function lessonsMine(
  targetDirArg?: string, deps: LessonsMineDeps = {},
): Promise<LessonsMineResult> {
  const root = resolveMainRoot(path.resolve(targetDirArg || process.cwd()));
  const plan = loadPlan(planStore.planStorePath(root));
  if (!plan) throw new Error('No master plan found; run nativ init first.');
  const tasks = planTasks(plan);
  const expired = expireOrReport(root);
  const store = mineLessons(root, tasks, readEvents(root).events);
  const routed = routeMined(root, tasks, deps.routeDeps ?? defaultRouteDeps());
  const taskFiles = new Map(tasks.map((t) => [t.id, t.targetFiles]));
  await draftAfterMining(root, store, taskFiles, deps.complete ?? architectComplete(root));
  const candidates = loadCandidates(candidatesFile(root)).candidates;
  const count = (status: string) => candidates.filter((c) => c.status === status).length;
  return { open: count('open'), drafted: count('drafted'), filed: routed.filed, expired };
}

export async function runLessonsMine(targetDir?: string): Promise<void> {
  const r = await lessonsMine(targetDir);
  console.log(
    `Lessons: ${r.open} open, ${r.drafted} drafted, ${r.filed} filed to architect or owner, `
    + `${r.expired} expired`,
  );
}
