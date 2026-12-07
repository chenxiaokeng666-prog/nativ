import { z } from 'zod';
import {
  runTaskStart,
  runTaskComplete,
  runTaskBlock,
  runTaskReclaim,
  runTaskEscalate,
  runTaskAdd,
  getRoleGuide,
  getRecommendedContractSlice,
  runTaskProposePatch,
} from '../commands/task.js';
import { SUBAGENT_TYPES, ESCALATION_TYPES } from './tools-parts.js';
import { runMilestoneArchive } from '../commands/milestone.js';
import path from 'node:path';
import pc from 'picocolors';
import type { MasterPlanTask } from '../modules/state/index.js';
import type { CurrentProviderId } from '../modules/execution/index.js';
import { loadPlan, resolveState, statePath } from '../modules/state/index.js';
import { listTasks, nextTask, showTask } from '../modules/app/index.js';
import type { NextParts, ListParts } from '../modules/app/index.js';
import { resolveSpecSlices, buildStyleSlice, taskEscalationHistory } from '../modules/contracts/index.js';
import { loadSettings, resolveRole, roleForTask } from '../modules/settings/index.js';
import { listModels } from '../modules/execution/index.js';
import {
  runWorktreeCreate,
  runWorktreeList,
  runWorktreeMerge,
  runWorktreeRemove,
} from '../commands/worktree.js';
import { runVerify } from '../commands/verify.js';
import { captureOutput } from './capture.js';
import type { ToolContext } from './tools-parts.js';

const listParts: ListParts = {
  roleGuide: (t) => getRoleGuide(t.assignedSubagent),
  contractSlice: (t) => getRecommendedContractSlice(t.assignedSubagent),
};

// Same routing as the CLI: load the provider catalog only when a stronger model may apply.
async function routedRole(root: string, task: MasterPlanTask) {
  const role = roleForTask(task);
  const first = resolveRole(root, role, task);
  const wantsStronger = task.complexity === 'complex' && loadSettings(root).routing.allowStrongerModel;
  if (!wantsStronger) return first;
  const list = await listModels(root, first.provider as CurrentProviderId);
  return resolveRole(root, role, task, list.models);
}

const nextParts: NextParts = {
  ...listParts,
  specSlices: (root, refs) => resolveSpecSlices(root, refs),
  style: (root, task) => buildStyleSlice(root, task),
  priorEscalations: (root, taskId) => taskEscalationHistory(root, taskId),
  model: async (root, task) => (await routedRole(root, task)).model,
};

/** Reports a use case refusal the way the CLI does, so the tool text stays the same. */
function reportRefusal(root: string, r: { code: string; reason: string }): void {
  if (r.code === 'no_plan') loadPlan(statePath(resolveState(path.resolve(root)), 'plan'));
  else console.error(pc.red(`\n✖ ${r.reason}\n`));
  process.exitCode = 1;
}

async function readNext(root: string): Promise<void> {
  const r = await nextTask({ root, json: true }, nextParts);
  if (!r.ok) return reportRefusal(root, r);
  if (r.state === 'ready') {
    console.log(JSON.stringify({
      status: 'ready', milestoneId: r.milestoneId, milestoneName: r.milestoneName, task: r.taskJson,
    }));
  } else if (r.state === 'all_done') {
    console.log(JSON.stringify({ status: 'all_milestones_completed', activeTask: null }));
  } else {
    console.log(JSON.stringify({
      status: r.state === 'blocked' ? 'milestone_blocked' : 'waiting_dependencies',
      milestoneId: r.milestoneId,
      milestoneName: r.milestoneName,
      activeTask: null,
    }));
  }
}

function readShow(root: string, taskId: string): void {
  const r = showTask({ root, taskId });
  if (!r.ok) return reportRefusal(root, r);
  console.log(JSON.stringify(r.json, null, 2));
}

export function registerTaskTools({ targetDir, registerNativTool, chooseCompleteDir }: ToolContext): void {
  registerNativTool(
    'task_next',
    {
      description: 'Get the next executable task in the active milestone, with its role guide and JIT contract ' +
        'slice (JSON).',
      inputSchema: {},
    },
    () => captureOutput(() => readNext(targetDir)),
  );

  registerNativTool(
    'task_list',
    {
      description: 'List project tasks from .ai/master_plan.json with optional filters (JSON summary; full for ' +
        'every field).',
      inputSchema: {
        available: z.boolean().optional().describe('Only tasks that are unblocked and ready for execution'),
        status: z
          .enum(['pending', 'in_progress', 'completed', 'blocked', 'dropped'])
          .optional()
          .describe('Filter by task status'),
        milestone: z.string().optional().describe('Filter by milestone ID or name'),
        fastPath: z.boolean().optional().describe('Only fast-path tasks'),
        full: z.boolean().optional().describe('Return every task field; the default is a short summary per task'),
      },
    },
    ({ available, status, milestone, fastPath, full }) =>
      captureOutput(async () => {
        const r = listTasks({ root: targetDir, available, status, milestone, fastPath, brief: !full }, listParts);
        if (!r.ok) return reportRefusal(targetDir, r);
        console.log(JSON.stringify(r.rows));
      }),
  );

  registerNativTool(
    'task_show',
    {
      description: 'Print one task by id, from the plan or from its milestone archive (JSON). Use it for old or ' +
        'archived tasks.',
      inputSchema: {
        taskId: z.string().min(1).describe('Task ID, e.g. task-12'),
      },
    },
    ({ taskId }) => captureOutput(async () => readShow(targetDir, taskId)),
  );

  registerNativTool(
    'milestone_archive',
    {
      description:
        'Archive finished milestones (comma-separated ids) after their regression suite passes. Needs a summary or ' +
          'summaries file.',
      inputSchema: {
        ids: z.string().min(1).describe('Milestone ID, or comma-separated IDs'),
        summary: z.string().optional().describe('One-line summary (required for one milestone)'),
        summaries: z.string().optional().describe('Path to a JSON file of milestone ID to summary'),
        check: z.string().optional().describe('Regression command; saved as regressionCommand'),
        timeout: z.number().int().optional().describe('Suite timeout in ms (default 10 minutes)'),
      },
    },
    ({ ids, summary, summaries, check, timeout }) =>
      captureOutput(() => runMilestoneArchive(ids, targetDir, { summary, summaries, check, timeout })),
  );

  registerNativTool(
    'task_add',
    {
      description:
        'Append a task to .ai/master_plan.json with an auto-incremented ID (JSON). Goes to the given milestone, ' +
          'else the active one; ' +
        'fastPath routes it to the fast-path milestone (created on first use).',
      inputSchema: {
        title: z.string().min(1).describe('Task title'),
        description: z.string().optional().describe('What the task must accomplish'),
        assignedSubagent: z
          .enum(SUBAGENT_TYPES as [string, ...string[]])
          .optional()
          .describe('Sub-agent role (default backend)'),
        milestone: z.string().optional().describe('Target milestone ID or name'),
        verificationCommand: z.string().optional().describe('Command the task complete gatekeeper runs'),
        targetFiles: z.array(z.string()).optional().describe('Files the task may modify'),
        dependencies: z.array(z.string()).optional().describe('Task IDs that must be completed first'),
        fastPath: z.boolean().optional().describe('Route to the fast-path track'),
        specRefs: z.array(z.string()).optional().describe('Spec anchors, e.g. ui_specs.md#appointment-list'),
        complexity: z.string().optional().describe('simple, standard or complex'),
        acceptanceCriteria: z.array(z.string()).optional().describe('Plain-language "done when" lines'),
        fixes: z
          .array(z.object({ taskId: z.string(), reason: z.enum(['regression', 'finding', 'gap']) }))
          .optional()
          .describe('Earlier tasks this one fixes, with the reason'),
        verificationKind: z.string().optional().describe('unit, integration, static-config, docs, probe or manual'),
        notes: z.string().optional().describe('Task notes; required for a manual check'),
        newMilestone: z.string().optional().describe('Create the next milestone with this name and add the task to it'),
        verifyTimeoutMs: z.number().optional().describe('Gate time limit in ms, 1000 to 3600000'),
      },
    },
    ({
      title, description, assignedSubagent, milestone, verificationCommand, targetFiles, dependencies, fastPath,
      specRefs, complexity, acceptanceCriteria, fixes, verificationKind, notes, newMilestone, verifyTimeoutMs,
    }) =>
      captureOutput(() =>
        runTaskAdd(title, targetDir, {
          description,
          agent: assignedSubagent,
          milestone,
          verify: verificationCommand,
          files: targetFiles,
          deps: dependencies,
          fastPath,
          specRefs,
          complexity,
          kind: verificationKind,
          notes,
          accept: acceptanceCriteria,
          fixes: fixes?.map((f: { taskId: string; reason: string }) => `${f.taskId}:${f.reason}`),
          newMilestone,
          verifyTimeout: verifyTimeoutMs,
          json: true,
        }),
      ),
  );

  registerNativTool(
    'task_start',
    {
      description: 'Claim a task and mark it in_progress. Refused when it is blocked, completed, waits on ' +
        'unfinished dependencies, or another agent holds a fresh claim. Calling it again on your own ' +
        'task refreshes the claim.',
      inputSchema: {
        taskId: z.string().min(1).describe('Task ID, e.g. task-12'),
        agent: z.string().optional().describe('Your agent id, so parallel agents do not take the same task'),
      },
    },
    ({ taskId, agent }) => captureOutput(() => runTaskStart(taskId, targetDir, { agent })),
  );

  registerNativTool(
    'task_complete',
    {
      description: "Mark a task as completed (always executes its verificationCommand; verification cannot be " +
        "skipped over MCP). Advances the milestone when all its tasks are done.",
      inputSchema: {
        taskId: z.string().min(1).describe('Task ID, e.g. task-12'),
        notes: z.string().optional().describe('Completion notes or summary'),
        worktree: z.string().optional().describe('Gate .worktrees/task-<taskId> instead of the main checkout'),
        skipVerify: z.unknown().optional().describe('Not accepted: only a human at a terminal may skip'),
      },
    },
    ({ taskId, notes, skipVerify, worktree }) =>
      captureOutput(async () => {
        if (skipVerify !== undefined) {
          throw new Error('skipVerify is not allowed over MCP. Only a human at a terminal can skip verification.');
        }
        const dir = chooseCompleteDir(targetDir, taskId, worktree);
        await runTaskComplete(taskId, dir, { notes });
      }),
  );

  registerNativTool(
    'verify',
    {
      description: "Run verification commands on demand for a task, milestone, or all completed tasks without " +
        "changing task status.",
      inputSchema: {
        taskId: z.string().optional().describe('Task ID to verify. Defaults to active in_progress task.'),
        milestone: z.string().optional().describe('Filter by milestone ID or name'),
        all: z.boolean().optional().describe('Run verification commands for all completed tasks to detect regressions'),
        isolation: z.enum(['none', 'clean']).optional().describe('In place or clean copy; default is the profile'),
      },
    },
    ({ taskId, milestone, all, isolation }) =>
      captureOutput(() => runVerify(taskId, targetDir, { milestone, all, isolation, json: true })),
  );

  registerNativTool(
    'task_block',
    {
      description: 'Mark a task as blocked with a required reason (e.g. verification failed after 3 attempts).',
      inputSchema: {
        taskId: z.string().min(1).describe('Task ID, e.g. task-12'),
        reason: z.string().min(1).describe('Why the task is blocked'),
      },
    },
    ({ taskId, reason }) => captureOutput(() => runTaskBlock(taskId, reason, targetDir)),
  );

  registerNativTool(
    'task_reclaim',
    {
      description: 'Put in_progress tasks whose agent stopped (claim older than olderThanHours, default 4) back to ' +
        'pending. Pass taskId to reclaim one task that has a stale or unrecorded claim.',
      inputSchema: {
        taskId: z.string().optional().describe('Reclaim only this task'),
        olderThanHours: z.number().positive().optional().describe('Age at which a claim counts as abandoned'),
        dryRun: z.boolean().optional().describe('Report without changing the plan'),
      },
    },
    ({ taskId, olderThanHours, dryRun }) =>
      captureOutput(() => runTaskReclaim(taskId, targetDir, { olderThan: olderThanHours, dryRun, json: true })),
  );

  registerNativTool(
    'task_escalate',
    {
      description: 'Escalate a contract or architectural blocker to the Architect (writes .ai/escalation.json and ' +
        'blocks the task).',
      inputSchema: {
        taskId: z.string().min(1).describe('Task ID, e.g. task-12'),
        type: z.enum(ESCALATION_TYPES).describe('Escalation type'),
        details: z.string().min(1).describe('Explanation of the contract gap or blocker'),
        affected: z.array(z.string()).optional().describe('Affected contract paths, e.g. [".ai/db_schema.json"]'),
      },
    },
    ({ taskId, type, details, affected }) =>
      captureOutput(() => runTaskEscalate(taskId, targetDir, { type, details, affected: affected?.join(',') })),
  );

  registerNativTool(
    'task_propose_patch',
    {
      description:
        'Propose an atomic modification to .ai/db_schema.json or .ai/api_contracts.json. ' +
        'Evaluated deterministically by the Contract Governor. Additive changes are auto-approved; ' +
        'destructive changes are rejected and trip the Circuit Breaker on 3 failures.',
      inputSchema: {
        taskId: z.string().min(1).describe('Task ID, e.g. task-12'),
        target: z.enum(['db_schema', 'api_contracts']).describe('Target contract to patch'),
        operation: z.enum(['ADD', 'ALTER', 'DROP', 'RENAME']).describe('Operation type'),
        path: z.string().min(1).describe('Dot-notation path to modify (e.g. users.columns.phone)'),
        value: z.any().optional().describe('Value or schema definition to apply'),
        reason: z.string().min(1).describe('Technical rationale for proposing this patch'),
        baseHash: z.string().optional().describe('Base schema hash to prevent concurrent dirty writes'),
      },
    },
    ({ taskId, target, operation, path: targetPath, value, reason, baseHash }) =>
      captureOutput(() =>
        runTaskProposePatch(targetDir, {
          taskId,
          target,
          operation,
          path: targetPath,
          value,
          reason,
          baseHash,
          json: true,
        }),
      ),
  );

  // ─── Worktree lifecycle tools ──────────────────────────────────────────────

  registerNativTool(
    'worktree_create',
    {
      description: 'Create an isolated Git worktree branch for a task with mounted .ai/ contracts (JSON).',
      inputSchema: {
        taskId: z.string().min(1).describe('Task ID, e.g. task-12'),
      },
    },
    ({ taskId }) => captureOutput(() => runWorktreeCreate(taskId, targetDir, { json: true })),
  );

  registerNativTool(
    'worktree_list',
    {
      description: 'List active agent Git worktrees and their branch mapping (JSON).',
      inputSchema: {},
    },
    () => captureOutput(() => runWorktreeList(targetDir, { json: true })),
  );

  registerNativTool(
    'worktree_merge',
    {
      description: 'Merge an agent worktree branch into the base branch (enforces Safe Merge Gatekeeper unless ' +
        'force is true).',
      inputSchema: {
        taskId: z.string().min(1).describe('Task ID, e.g. task-12'),
        force: z.boolean().optional().describe('Bypass Safe Merge Gatekeeper checks'),
      },
    },
    ({ taskId, force }) => captureOutput(() => runWorktreeMerge(taskId, targetDir, { force, json: true })),
  );

  registerNativTool(
    'worktree_remove',
    {
      description: 'Safely remove an agent worktree and discard its branch without merging.',
      inputSchema: {
        taskId: z.string().min(1).describe('Task ID, e.g. task-12'),
        force: z.boolean().optional().describe('Force removal'),
      },
    },
    ({ taskId, force }) => captureOutput(() => runWorktreeRemove(taskId, targetDir, { force, json: true })),
  );
}
