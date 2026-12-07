import fs from 'node:fs';
import { refuseHeadless } from '../../core/human-gate.js';
import { getPlanPath } from './task-common.js';
import { reclaimTasks, renderReclaim } from '../../modules/app/index.js';
import type { ReclaimedTask } from '../../modules/app/index.js';
import { printRendered } from './task-lifecycle.js';

export interface TaskReclaimOptions {
  /** Claims at least this many hours old are abandoned (default 4). */
  olderThan?: number;
  dryRun?: boolean;
  json?: boolean;
  /** Human override: reclaim a named task even though its claim is fresh. */
  force?: boolean;
}

export type { ReclaimedTask };

export interface TaskReclaimResult {
  reclaimed: ReclaimedTask[];
  /** in_progress tasks with no claim time (started before claims existed): reclaim them by id. */
  unknownAge: string[];
}

/** Puts in_progress tasks whose agent stopped (crash, closed session) back to pending so another agent can take them. */
export async function runTaskReclaim(taskId?: string, targetDirArg?: string, options: TaskReclaimOptions = {}): Promise<TaskReclaimResult | null> {
  // `nativ task reclaim <dir>` reads naturally, so a lone existing directory is the target, not a task id.
  if (taskId && !targetDirArg && fs.existsSync(taskId) && fs.statSync(taskId).isDirectory()) {
    targetDirArg = taskId;
    taskId = undefined;
  }
  const { targetDir } = getPlanPath(targetDirArg);
  const input = { taskId, root: targetDir, olderThan: options.olderThan, dryRun: options.dryRun, force: options.force };
  const forceAllowed = () => !refuseHeadless('nativ task reclaim --force');
  const out = await reclaimTasks(input, { forceAllowed });
  printRendered(renderReclaim(out, options.json === true));
  if (!out.ok) return null;
  return { reclaimed: out.reclaimed, unknownAge: out.unknownAge };
}
