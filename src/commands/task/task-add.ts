import { refuseHeadless } from '../../modules/gate/index.js';
import { addTask, renderAdd } from '../../modules/app/index.js';
import type { RetiresOutcome } from '../../modules/app/index.js';
import { printRendered } from './task-lifecycle.js';
import { getPlanPath, getRoleGuide, planCheckRefusal, TaskAddOptions, TaskAddResult } from './task-common.js';

// Old import paths keep working; the id helpers and types now live in the app module.
export { FAST_PATH_MILESTONE_NAME, generateNextTaskId, generateNextMilestoneId } from '../../modules/app/index.js';
export type { RetiresOutcome };

/** Appends a task to the plan; the use case decides, this prints. */
export async function runTaskAdd(
  title: string,
  targetDirArg?: string,
  options: TaskAddOptions & {
    verifyTimeout?: number;
    fixes?: string | string[];
    retiresTests?: string | string[];
  } = {},
): Promise<(TaskAddResult & { retires?: RetiresOutcome }) | null> {
  if (options.skipPlanCheck && refuseHeadless('nativ task add --skip-plan-check')) return null;
  const { targetDir } = getPlanPath(targetDirArg);
  const out = await addTask({ title, root: targetDir, options }, { planCheck: planCheckRefusal });
  printRendered(renderAdd(out, options.json === true, getRoleGuide));
  if (!out.ok) return null;
  return out.retires ? { ...out.result, retires: out.retires } : out.result;
}
