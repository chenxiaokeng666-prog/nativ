import { isDocPath } from '../../core/doc-paths.js';
import pc from 'picocolors';
import {
  isSubagentType,
  MasterPlan,
  MasterPlanMilestone,
  MasterPlanTask,
  TaskComplexity,
  TaskFix,
  FIX_REASONS,
  FixReason,
  VerificationKind,
  SUBAGENT_TYPES,
  validateMasterPlanTask,
} from '../../scanner/types.js';
import { configuredInvocation } from '../../core/setup/setup-planner.js';
import { cliString, resolveCliInvocation } from '../../core/setup/types.js';
import { withPlanLock } from '../../core/lock-manager.js';
import { checkPlanChange, isRefusal, proposePlanChange } from '../../core/plan-changes.js';
import { archivedTaskIds } from '../../core/milestone-archive.js';
import { refuseHeadless } from '../../core/human-gate.js';
import {
  getPlanPath,
  getRoleGuide,
  planCheckRefusal,
  TaskAddOptions,
  TaskAddResult,
} from './task-common.js';

/** What happened to the retired-tests list; the list itself only enters the plan by review. */
export interface RetiresOutcome {
  paths: string[];
  proposalId?: string;
  refusal?: string;
  note: string;
}

const BLOCKED_NOTE = 'Deleting those tests stays blocked until the proposal is approved.';

export const FAST_PATH_MILESTONE_NAME = 'Fast-Path Tasks';

/** Next `<prefix><n>` after the highest existing number, keeping that ID's zero-padding. */
function nextNumberedId(ids: string[], prefix: string, defaultWidth: number): string {
  const pattern = new RegExp(`^${prefix}(\\d+)$`);
  let max = 0;
  let width = defaultWidth;
  for (const id of ids) {
    const match = pattern.exec(id);
    if (match && Number(match[1]) >= max) {
      max = Number(match[1]);
      width = match[1].length;
    }
  }
  const taken = new Set(ids);
  let n = max + 1;
  let candidate = `${prefix}${String(n).padStart(width, '0')}`;
  while (taken.has(candidate)) candidate = `${prefix}${String(++n).padStart(width, '0')}`;
  return candidate;
}

export function generateNextTaskId(plan: MasterPlan): string {
  const live = plan.milestones.flatMap((m) => m.tasks.map((t) => t.id));
  return nextNumberedId([...live, ...archivedTaskIds(plan)], 'task-', 2);
}

export function generateNextMilestoneId(plan: MasterPlan): string {
  return nextNumberedId(plan.milestones.map((m) => m.id), 'm', 1);
}

function splitList(value: string | string[] | undefined): string[] {
  const items = Array.isArray(value) ? value : value ? [value] : [];
  return items
    .flatMap((item) => item.split(','))
    .map((item) => item.trim())
    .filter(Boolean);
}

/** Parses "task-3:regression" entries; returns the first bad entry as an error. */
function parseFixes(items: string[]): { fixes: TaskFix[]; bad?: string } {
  const fixes: TaskFix[] = [];
  for (const item of items) {
    const [taskId, reason, ...extra] = item.split(':').map((part) => part.trim());
    const valid = taskId && !extra.length && (FIX_REASONS as readonly string[]).includes(reason);
    if (!valid) return { fixes, bad: item };
    fixes.push({ taskId, reason: reason as FixReason });
  }
  return { fixes };
}

const isVerifyTimeout = (ms: number) => Number.isInteger(ms) && ms >= 1_000 && ms <= 3_600_000;

function failTaskAdd(code: string, message: string, json?: boolean): null {
  if (json) console.log(JSON.stringify({ error: { code, message } }, null, 2));
  else console.error(pc.red(`\n✖ ${message}\n`));
  process.exitCode = 1;
  return null;
}

/** Default check for a docs task: `nativ check docs` on its markdown files, or '' without any. */
function defaultDocsCheck(targetFiles: string[]): string {
  const docs = targetFiles.filter((f) => /\.md$/i.test(f));
  if (!docs.length) return '';
  const root = process.cwd();
  const cli = cliString(configuredInvocation(root) ?? resolveCliInvocation({}));
  return `${cli} check docs ${docs.join(' ')}`;
}

/** Resolves a milestone by exact ID, exact name, or a unique partial name (all case-insensitive). */
function findMilestone(plan: MasterPlan, query: string): MasterPlanMilestone | MasterPlanMilestone[] | null {
  const q = query.trim().toLowerCase();
  const exact = plan.milestones.find((m) => m.id.toLowerCase() === q || m.name.toLowerCase() === q);
  if (exact) return exact;
  const partial = plan.milestones.filter((m) => m.name.toLowerCase().includes(q));
  if (partial.length === 1) return partial[0];
  return partial.length > 1 ? partial : null;
}

/**
 * Appends a task to .ai/master_plan.json with an auto-incremented ID.
 * Routing: --milestone wins; otherwise fast-path tasks go to the fast-path milestone (created on
 * first use) and planned tasks to the active milestone. Completed milestones are reopened.
 */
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
  const { planPath, targetDir } = getPlanPath(targetDirArg);
  const added = await withPlanLock(planPath, (plan, ctx) => {
    if (!Array.isArray(plan.milestones)) {
      ctx.abort();
      return failTaskAdd('INVALID_PLAN', '.ai/master_plan.json is missing its "milestones" array', options.json);
    }

    const cleanTitle = (title ?? '').trim();
    if (!cleanTitle) {
      ctx.abort();
      return failTaskAdd('INVALID_TITLE', 'A task title is required', options.json);
    }

    const agent = (options.agent ?? 'backend').trim();
    if (!isSubagentType(agent)) {
      ctx.abort();
      return failTaskAdd('INVALID_AGENT', `Unknown sub-agent "${agent}". Expected one of: ${SUBAGENT_TYPES.join(', ')}`, options.json);
    }

    const existingIds = new Set([
      ...plan.milestones.flatMap((m) => m.tasks.map((t) => t.id)),
      ...archivedTaskIds(plan),
    ]);
    const verifyTimeout = options.verifyTimeout;
    if (verifyTimeout !== undefined && !isVerifyTimeout(verifyTimeout)) {
      ctx.abort();
      const message = 'The verify timeout must be a whole number of ms from 1000 to 3600000.';
      return failTaskAdd('INVALID_VERIFY_TIMEOUT', message, options.json);
    }

    const deps = [...new Set(splitList(options.deps))];
    const unknownDeps = deps.filter((d) => !existingIds.has(d));
    if (unknownDeps.length) {
      ctx.abort();
      return failTaskAdd('UNKNOWN_DEPENDENCY', `Unknown dependency task ID(s): ${unknownDeps.join(', ')}`, options.json);
    }

    const parsed = parseFixes(splitList(options.fixes));
    if (parsed.bad) {
      ctx.abort();
      const message = `Bad --fixes "${parsed.bad}". Use <taskId>:<${FIX_REASONS.join('|')}>`;
      return failTaskAdd('INVALID_FIXES', message, options.json);
    }
    const unknownFixes = parsed.fixes.filter((f) => !existingIds.has(f.taskId));
    if (unknownFixes.length) {
      ctx.abort();
      const message = `Unknown fixes task ID(s): ${unknownFixes.map((f) => f.taskId).join(', ')}`;
      return failTaskAdd('UNKNOWN_FIXES_TASK', message, options.json);
    }

    const live = plan.milestones.flatMap((m) => m.tasks);
    const droppedIds = new Set(live.filter((t) => t.status === 'dropped').map((t) => t.id));
    for (const m of plan.milestones) for (const id of m.archived?.droppedTaskIds ?? []) droppedIds.add(id);
    const droppedDeps = deps.filter((d) => droppedIds.has(d));
    if (droppedDeps.length) {
      ctx.abort();
      const message = `Dependency on dropped task(s): ${droppedDeps.join(', ')}`;
      return failTaskAdd('DROPPED_DEPENDENCY', message, options.json);
    }

    const fastPath = options.fastPath === true;
    let milestone: MasterPlanMilestone | undefined;
    let createdMilestone = false;

    const newName = options.newMilestone?.trim();
    if (options.newMilestone !== undefined && !newName) {
      ctx.abort();
      return failTaskAdd('INVALID_MILESTONE_NAME', 'A new milestone needs a name', options.json);
    }
    if (newName && (options.milestone || fastPath)) {
      ctx.abort();
      return failTaskAdd('CONFLICTING_OPTIONS', '--new-milestone cannot be used with --milestone or --fast-path', options.json);
    }
    const stillOpen = plan.milestones.filter((m) => !m.fastPath && m.status !== 'completed');
    if (newName && stillOpen.length && !options.force) {
      ctx.abort();
      const ids = stillOpen.map((m) => m.id).join(', ');
      return failTaskAdd('MILESTONE_STILL_OPEN', `Milestone ${ids} is not completed yet. Finish it first, or pass --force`, options.json);
    }

    if (newName) {
      milestone = { id: generateNextMilestoneId(plan), name: newName, status: 'in_progress', tasks: [] };
      plan.milestones.push(milestone);
      // An open active milestone keeps focus; the new one only takes over when none is open.
      const active = plan.milestones.find((m) => m.id === plan.activeMilestoneId);
      const activeOpen = !!active && active.status !== 'completed' && !active.archived;
      if (!activeOpen) {
        plan.activeMilestoneId = milestone.id;
        plan.overallStatus = 'in_progress';
      }
      createdMilestone = true;
    } else if (options.milestone) {
      const found = findMilestone(plan, options.milestone);
      if (Array.isArray(found)) {
        ctx.abort();
        return failTaskAdd('AMBIGUOUS_MILESTONE', `"${options.milestone}" matches several milestones: ${found.map((m) => m.id).join(', ')}`, options.json);
      }
      if (!found) {
        ctx.abort();
        return failTaskAdd('UNKNOWN_MILESTONE', `Milestone "${options.milestone}" not found`, options.json);
      }
      milestone = found;
    } else if (fastPath) {
      milestone = plan.milestones.find((m) => m.fastPath === true && !m.archived);
      if (!milestone) {
        milestone = { id: generateNextMilestoneId(plan), name: FAST_PATH_MILESTONE_NAME, status: 'pending', fastPath: true, tasks: [] };
        plan.milestones.push(milestone);
        createdMilestone = true;
      }
    } else {
      const active = plan.milestones.find((m) => m.id === plan.activeMilestoneId);
      milestone = active && active.status !== 'completed' ? active : plan.milestones.find((m) => m.status !== 'completed');
      if (!milestone) {
        ctx.abort();
        return failTaskAdd('NO_OPEN_MILESTONE', 'Every milestone is completed. Pass --milestone <id> to reopen one, or --fast-path', options.json);
      }
    }

    if (milestone.archived) {
      ctx.abort();
      const how = `Restore it first with: nativ milestone restore ${milestone.id}`;
      return failTaskAdd('MILESTONE_ARCHIVED', `Milestone ${milestone.id} is archived. ${how}`, options.json);
    }

    const retiresTests = [...new Set(splitList(options.retiresTests).map((p) => p.replace(/\\/g, '/')))];
    const specRefs = [...new Set(splitList(options.specRefs))];
    const acceptanceCriteria = (Array.isArray(options.accept) ? options.accept : options.accept ? [options.accept] : [])
      .map((item) => item.trim())
      .filter(Boolean);
    const complexity = options.complexity?.trim().toLowerCase();

    const kind = options.kind?.trim().toLowerCase();
    const notes = (options.notes ?? '').trim();
    if (kind === 'manual' && !notes) {
      ctx.abort();
      return failTaskAdd('MANUAL_NEEDS_NOTES', 'A manual check needs --notes saying what the person must confirm', options.json);
    }
    const files = splitList(options.files);
    const badDoc = agent === 'documenter' ? files.find((f) => !isDocPath(f)) : undefined;
    if (badDoc) {
      ctx.abort();
      return failTaskAdd('DOC_TARGET_REQUIRED', `A documenter task may only target docs; "${badDoc}" is not a doc path`, options.json);
    }
    let verify = (options.verify ?? '').trim();
    if (kind === 'docs' && !verify) verify = defaultDocsCheck(files);

    const task: MasterPlanTask = {
      id: generateNextTaskId(plan),
      title: cleanTitle,
      description: (options.description ?? '').trim(),
      assignedSubagent: agent,
      dependencies: deps,
      targetFiles: files,
      status: 'pending',
      verificationCommand: verify,
      notes,
      ...(fastPath ? { fastPath: true } : {}),
      ...(verifyTimeout !== undefined ? { verifyTimeoutMs: verifyTimeout } : {}),
      ...(specRefs.length ? { specRefs } : {}),
      ...(complexity ? { complexity: complexity as TaskComplexity } : {}),
      ...(kind ? { verificationKind: kind as VerificationKind } : {}),
      ...(parsed.fixes.length ? { fixes: parsed.fixes } : {}),
      ...(acceptanceCriteria.length ? { acceptanceCriteria } : {}),
    };

    const problems = validateMasterPlanTask(task);
    if (problems.length) {
      ctx.abort();
      return failTaskAdd('INVALID_TASK', problems.join('; '), options.json);
    }

    milestone.tasks.push(task);
    const planRefusal = options.skipPlanCheck ? null : planCheckRefusal(plan, task, targetDir);
    if (planRefusal) {
      ctx.abort();
      return failTaskAdd('PLAN_CHECK_FAILED', planRefusal, options.json);
    }
    const retiresVerdict = retiresTests.length ? checkPlanChange(plan, task.id, { retiresTests }) : null;
    if (typeof retiresVerdict === 'string') {
      ctx.abort();
      return failTaskAdd('INVALID_RETIRES_TESTS', retiresVerdict, options.json);
    }
    const reopenedMilestone = milestone.status === 'completed';
    if (reopenedMilestone) milestone.status = 'in_progress';
    if (plan.overallStatus === 'completed') plan.overallStatus = 'in_progress';

    const result: TaskAddResult = { task, milestoneId: milestone.id, milestoneName: milestone.name, createdMilestone, reopenedMilestone };
    return { result, retiresTests, fastPath };
  });
  if (!added) return null;
  const retires = fileRetiresProposal(targetDir, added.result.task.id, added.retiresTests);
  report(added.result, added.fastPath, retires, options.json === true);
  return retires ? { ...added.result, retires } : added.result;
}

/** Files the retired-tests list as a plan change; the saved task stays whatever happens. */
function fileRetiresProposal(root: string, taskId: string, paths: string[]): RetiresOutcome | undefined {
  if (!paths.length) return undefined;
  const reason = `${taskId} was added with --retires-tests and needs a review before it can delete tests`;
  const proposal = proposePlanChange(root, { taskId, retiresTests: paths, reason });
  if (isRefusal(proposal)) {
    const note = `The proposal was refused, so the task has no retired tests. ${BLOCKED_NOTE}`;
    return { paths, refusal: proposal.message, note };
  }
  return { paths, proposalId: proposal.id, note: BLOCKED_NOTE };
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
