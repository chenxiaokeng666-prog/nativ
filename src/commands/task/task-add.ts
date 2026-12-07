import pc from 'picocolors';
import { refuseHeadless } from '../../modules/gate/index.js';
import { addTask } from '../../modules/app/index.js';
import type { RetiresOutcome } from '../../modules/app/index.js';
import { getPlanPath, getRoleGuide, planCheckRefusal, TaskAddOptions, TaskAddResult } from './task-common.js';

// Old import paths keep working; the id helpers and types now live in the app module.
export { FAST_PATH_MILESTONE_NAME, generateNextTaskId, generateNextMilestoneId } from '../../modules/app/index.js';
export type { RetiresOutcome };

function failTaskAdd(code: string, message: string, json?: boolean): null {
  if (json) console.log(JSON.stringify({ error: { code, message } }, null, 2));
  else console.error(pc.red(`\n✖ ${message}\n`));
  process.exitCode = 1;
  return null;
}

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
  if (!out.ok) return out.code === 'no_plan' ? null : failTaskAdd(out.code, out.message, options.json);
  report(out.result, out.fastPath, out.retires, options.json === true);
  return out.retires ? { ...out.result, retires: out.retires } : out.result;
}

function report(result: TaskAddResult, fastPath: boolean, retires: RetiresOutcome | undefined, json: boolean): void {
  const { task, milestoneId, milestoneName, createdMilestone, reopenedMilestone } = result;
  if (json) {
    console.log(JSON.stringify(retires ? { ...result, retires } : result));
    return;
  }
  const track = fastPath ? pc.magenta(' [fast path]') : '';
  console.log(pc.green(`\n✔ Task [${pc.bold(task.id)}] added to [${milestoneId}] ${milestoneName}`) + track);
  if (createdMilestone) console.log(pc.cyan(`  Created ${fastPath ? 'fast-path ' : ''}milestone [${milestoneId}]`));
  if (reopenedMilestone) console.log(pc.yellow(`  Reopened completed milestone [${milestoneId}]`));
  console.log(pc.dim('  Title:    ') + task.title);
  console.log(pc.dim('  Agent:    ') + pc.magenta(`[${task.assignedSubagent}]`) + pc.dim(` -> ${getRoleGuide(task.assignedSubagent)}`));
  console.log(pc.dim('  Files:    ') + (task.targetFiles.length ? pc.cyan(task.targetFiles.join(', ')) : pc.dim('none')));
  console.log(pc.dim('  Verify:   ') + (task.verificationCommand ? pc.yellow(`\`${task.verificationCommand}\``) : pc.dim('none (completion will not be gated)')));
  if (task.dependencies.length) console.log(pc.dim('  Deps:     ') + task.dependencies.join(', '));
  if (retires?.proposalId) {
    console.log(pc.yellow(`  Retires:  proposal ${retires.proposalId} for ${retires.paths.join(', ')}. ${retires.note}`));
  }
  if (retires?.refusal) console.log(pc.red(`  Retires:  ${retires.refusal} ${retires.note}`));
  console.log(pc.dim('\n  Start it: ') + pc.white(`nativ task start ${task.id}\n`));
}
