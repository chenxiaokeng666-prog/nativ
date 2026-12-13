// Add use case.
import path from 'node:path';
import { withPlanLock, isSubagentType, SUBAGENT_TYPES } from '../modules/state/index.js';
import { planStore } from '../modules/plan/index.js';
import { checkPlanChange } from '../modules/governance/index.js';
import { PlanCheck } from './task-shared.js';
import {
  AddTaskOptions, AddResult, TaskAddResult, AddFailure, failAdd, pickMilestone, checkLinks,
  fileRetiresProposal, buildTask,
} from './task-add-checks.js';

/**
 * Appends a task to the plan with an auto-incremented ID.
 * Routing: --milestone wins; otherwise fast-path tasks go to the fast-path milestone (created on
 * first use) and planned tasks to the active milestone. Completed milestones are reopened.
 */
export async function addTask(
  input: { title: string; root: string; options?: AddTaskOptions },
  deps: { planCheck: PlanCheck },
): Promise<AddResult> {
  const options = input.options ?? {};
  const targetDir = path.resolve(input.root);
  const planPath = planStore.planStorePath(targetDir);
  type Outcome = AddFailure | { result: TaskAddResult; retiresTests: string[] };
  const added = await withPlanLock(planPath, (plan, ctx): Outcome => {
    const abort = (f: AddFailure) => { ctx.abort(); return f; };
    if (!Array.isArray(plan.milestones)) {
      return abort(failAdd('INVALID_PLAN', '.ai/master_plan.json is missing its "milestones" array'));
    }
    const cleanTitle = (input.title ?? '').trim();
    if (!cleanTitle) return abort(failAdd('INVALID_TITLE', 'A task title is required'));
    const agent = (options.agent ?? 'backend').trim();
    if (!isSubagentType(agent)) {
      const expected = SUBAGENT_TYPES.join(', ');
      return abort(failAdd('INVALID_AGENT', `Unknown sub-agent "${agent}". Expected one of: ${expected}`));
    }
    const links = checkLinks(plan, options);
    if ('ok' in links) return abort(links);
    const picked = pickMilestone(plan, options);
    if ('ok' in picked) return abort(picked);
    const { milestone } = picked;
    if (milestone.archived) {
      const how = `Restore it first with: nativ milestone restore ${milestone.id}`;
      return abort(failAdd('MILESTONE_ARCHIVED', `Milestone ${milestone.id} is archived. ${how}`));
    }
    const built = buildTask(plan, options, agent, cleanTitle, links);
    if ('ok' in built) return abort(built);
    const { task, retiresTests } = built;
    milestone.tasks.push(task);
    const planRefusal = options.skipPlanCheck ? null : deps.planCheck(plan, task, targetDir);
    if (planRefusal) return abort(failAdd('PLAN_CHECK_FAILED', planRefusal));
    const retiresVerdict = retiresTests.length ? checkPlanChange(plan, task.id, { retiresTests }) : null;
    if (typeof retiresVerdict === 'string') return abort(failAdd('INVALID_RETIRES_TESTS', retiresVerdict));
    const reopenedMilestone = milestone.status === 'completed';
    if (reopenedMilestone) milestone.status = 'in_progress';
    if (plan.overallStatus === 'completed') plan.overallStatus = 'in_progress';
    const result: TaskAddResult = {
      task,
      milestoneId: milestone.id,
      milestoneName: milestone.name,
      createdMilestone: picked.created,
      reopenedMilestone,
    };
    return { result, retiresTests };
  });
  if (!added) return failAdd('no_plan', 'The plan could not be edited.');
  if ('ok' in added) return added;
  const retires = fileRetiresProposal(targetDir, added.result.task.id, added.retiresTests);
  return { ok: true, result: added.result, fastPath: options.fastPath === true, retires };
}
