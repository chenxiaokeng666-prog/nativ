import fs from 'node:fs';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { Writable } from 'node:stream';
import { z } from 'zod';
import {
  runTaskList,
  runTaskNext,
  runTaskStart,
  runTaskComplete,
  runTaskBlock,
  runTaskReclaim,
  runTaskEscalate,
  runTaskAdd,
  runTaskProposePatch,
} from '../commands/task.js';
import { SUBAGENT_TYPES, ESCALATION_TYPES } from '../scanner/types.js';
import { runInit } from '../commands/init.js';
import { runTriage } from '../commands/triage.js';
import { runStatus } from '../commands/status.js';
import { runDoctor } from '../commands/doctor.js';
import { runValidate } from '../commands/validate.js';
import { runMilestoneArchive } from '../commands/milestone.js';
import { runTaskShow } from '../commands/task/task-show.js';
import {
  runWorktreeCreate,
  runWorktreeList,
  runWorktreeMerge,
  runWorktreeRemove,
} from '../commands/worktree.js';
import { runDbStatus, runDbInspect, runDbDiff } from '../commands/db.js';
import { runVerify } from '../commands/verify.js';
import { runLearnPropose } from '../commands/learn.js';
import { runScorecard } from '../commands/scorecard.js';
import { runQueueStatus, runQueueStop } from '../commands/queue.js';
import { runFindingAdd, FINDING_KINDS, FINDING_SEVERITIES } from '../commands/finding.js';
import { isRefusal, proposePlanChange } from '../core/plan-changes.js';
import { runTestGen } from '../commands/test-gen.js';
import { runBench } from '../commands/bench.js';
import { TEST_FRAMEWORKS } from '../core/test-generator-types.js';
import { packageVersion } from '../core/version.js';
import { runReview, runDigestList } from '../commands/review.js';
import { MCP_TOOLS } from '../modules/state/index.js';
import { captureOutput } from './capture.js';
import { inboxAgentKey, takeInboxMessages } from './tools.js';
import { registerMcpResources, MCP_RESOURCES } from './resources.js';

export { captureOutput } from './capture.js';
export { registerMcpResources, MCP_RESOURCES } from './resources.js';

export { ESCALATION_TYPES } from '../scanner/types.js';

/**
 * Resolve the one worktree a task may be gated in: <root>/.worktrees/task-<taskId>.
 * Any other path, a missing folder or a symlink escape is refused.
 */
export function resolveTaskWorktree(root: string, taskId: string, requested: string): string {
  const expected = path.join(path.resolve(root), '.worktrees', `task-${taskId}`);
  if (path.resolve(root, requested) !== expected) {
    throw new Error(`worktree must be ${expected}`);
  }
  if (!fs.existsSync(expected)) {
    throw new Error(`worktree does not exist: ${expected}`);
  }
  if (fs.realpathSync(expected) !== path.join(fs.realpathSync(root), '.worktrees', `task-${taskId}`)) {
    throw new Error('worktree resolves outside the project');
  }
  return expected;
}

/**
 * Folder to gate a task in: an explicit worktree is validated (and may throw); without one,
 * the task's own worktree if it passes the same checks, else the project root.
 */
export function chooseCompleteDir(root: string, taskId: string, requested?: string): string {
  if (requested) return resolveTaskWorktree(root, taskId, requested);
  try {
    return resolveTaskWorktree(root, taskId, path.join('.worktrees', `task-${taskId}`));
  } catch {
    return path.resolve(root);
  }
}

/**
 * Native MCP (Model Context Protocol) server for Nativ over stdio.
 *
 * stdout is reserved for JSON-RPC frames, so the existing CLI handlers (which print via console.*)
 * run inside `captureOutput`, which collects their output and returns it as tool content.
 * Air-gap: only masked, structure-only commands are exposed. `db sync`, `db ui` and `init --force`
 * are intentionally absent, and every tool is bound to the server's project root.
 */
export function createMcpServer(targetDirArg?: string): McpServer {
  const targetDir = path.resolve(targetDirArg || process.cwd());
  const server = new McpServer({ name: 'nativ', version: packageVersion() });

  const allowedTools = new Set(Object.values(MCP_TOOLS));
  const registered = new Set<string>();

  function registerNativTool(
    baseName: string,
    meta: { description: string; inputSchema: Record<string, z.ZodTypeAny> },
    handler: (args: any) => Promise<CallToolResult>,
  ) {
    if (!allowedTools.has(baseName)) throw new Error(`MCP tool ${baseName} is not in the command policy`);
    registered.add(baseName);
    server.registerTool(`nativ_${baseName}`, meta as any, handler);
  }

  // ─── Task lifecycle tools ──────────────────────────────────────────────────

  registerNativTool(
    'task_next',
    {
      description: 'Get the next executable task in the active milestone, with its role guide and JIT contract slice (JSON).',
      inputSchema: {},
    },
    () => captureOutput(() => runTaskNext(targetDir, { json: true })),
  );

  registerNativTool(
    'task_list',
    {
      description: 'List project tasks from .ai/master_plan.json with optional filters (JSON summary; full for every field).',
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
      captureOutput(() => runTaskList(targetDir, { available, status, milestone, fastPath, json: true, brief: !full })),
  );

  registerNativTool(
    'task_show',
    {
      description: 'Print one task by id, from the plan or from its milestone archive (JSON). Use it for old or archived tasks.',
      inputSchema: {
        taskId: z.string().min(1).describe('Task ID, e.g. task-12'),
      },
    },
    ({ taskId }) => captureOutput(() => runTaskShow(taskId, targetDir, { json: true })),
  );

  registerNativTool(
    'milestone_archive',
    {
      description:
        'Archive finished milestones (comma-separated ids) after their regression suite passes. Needs a summary or summaries file.',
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
        'Append a task to .ai/master_plan.json with an auto-incremented ID (JSON). Goes to the given milestone, else the active one; ' +
        'fastPath routes it to the fast-path milestone (created on first use).',
      inputSchema: {
        title: z.string().min(1).describe('Task title'),
        description: z.string().optional().describe('What the task must accomplish'),
        assignedSubagent: z.enum(SUBAGENT_TYPES as [string, ...string[]]).optional().describe('Sub-agent role (default backend)'),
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
      description: 'Claim a task and mark it in_progress. Refused when it is blocked, completed, waits on unfinished dependencies, or another agent holds a fresh claim. Calling it again on your own task refreshes the claim.',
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
      description: "Mark a task as completed (always executes its verificationCommand; verification cannot be skipped over MCP). Advances the milestone when all its tasks are done.",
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
      description: "Run verification commands on demand for a task, milestone, or all completed tasks without changing task status.",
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
    'triage',
    {
      description: 'Self-heal escalations: evaluate pending escalations (or one), apply sandbox-proven additive contract fixes and unblock their tasks. Returns compact JSON; items classified REQUIRE_HUMAN_DECISION carry a humanCard to present to the human.',
      inputSchema: {
        escalationId: z.string().optional().describe('Triage only this escalation, e.g. esc-03; default: every pending one'),
        apply: z.boolean().optional().describe('Write proven safe patches and unblock tasks (default true)'),
      },
    },
    ({ escalationId, apply }) =>
      captureOutput(() =>
        runTriage(escalationId, targetDir, {
          all: !escalationId,
          apply: apply ?? true,
          json: true,
          interactive: false,
          // stdout carries the MCP protocol, so triage output is routed into the captured tool result.
          output: new Writable({
            write(chunk, _encoding, done) {
              console.log(String(chunk).replace(/\n$/, ''));
              done();
            },
          }),
        }),
      ),
  );

  registerNativTool(
    'task_reclaim',
    {
      description: 'Put in_progress tasks whose agent stopped (claim older than olderThanHours, default 4) back to pending. Pass taskId to reclaim one task that has a stale or unrecorded claim.',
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
      description: 'Escalate a contract or architectural blocker to the Architect (writes .ai/escalation.json and blocks the task).',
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
    'learn_propose',
    {
      description:
        'Propose a project lesson the contracts do not capture, for later workers. ' +
        'It waits for a human to approve it in a terminal; there is no tool to approve.',
      inputSchema: {
        insight: z.string().min(1).describe('One line: what the next worker must know'),
        details: z.string().optional().describe('Longer explanation'),
        role: z.enum(SUBAGENT_TYPES as [string, ...string[]]).optional().describe('Only workers with this role see it'),
        files: z.array(z.string()).optional().describe('Files, dirs or globs; only tasks touching them see it'),
        taskId: z.string().optional().describe('The task where it came up'),
      },
    },
    ({ insight, details, role, files, taskId }) =>
      captureOutput(() =>
        runLearnPropose(insight, targetDir, { details, role, files: files?.join(','), task: taskId, json: true }),
      ),
  );

  registerNativTool(
    'inbox',
    {
      description: 'Return pending messages from the owner and mark them delivered. Check between steps.',
      inputSchema: {
        agent: z.string().optional().describe('Your agent id; defaults to the current agent'),
      },
    },
    async ({ agent }) => {
      const messages = takeInboxMessages(targetDir, inboxAgentKey(agent), 'mcp');
      const text = messages.length ? messages.join('\n') : 'No new messages from the owner.';
      return { content: [{ type: 'text' as const, text }] };
    },
  );

  registerNativTool(
    'finding_add',
    {
      description: 'File one finding about a defect in completed work. No free text is stored.',
      inputSchema: {
        taskId: z.string().min(1).describe('Task ID the defect belongs to'),
        kind: z.enum(FINDING_KINDS).describe('Kind of finding'),
        severity: z.enum(FINDING_SEVERITIES).describe('Severity'),
        file: z.string().optional().describe('File the finding is about'),
      },
    },
    ({ taskId, kind, severity, file }) =>
      captureOutput(async () => runFindingAdd(taskId, targetDir, { kind, severity, file })),
  );

  registerNativTool(
    'scorecard',
    {
      description: 'Read-only scorecard of first try, scope, cost and quality per role and model.',
      inputSchema: {
        by: z.enum(['role', 'model', 'both']).optional().describe('Grouping, default both'),
        milestone: z.string().optional().describe('Only this milestone'),
        since: z.string().optional().describe('Only events from this day, YYYY-MM-DD'),
        task: z.string().optional().describe('One task with every attempt'),
      },
    },
    ({ by, milestone, since, task }) =>
      captureOutput(async () => runScorecard(targetDir, { by, milestone, since, task, json: true })),
  );

  registerNativTool(
    'queue_status',
    {
      description: 'Read-only state of the background queue: milestone, runs, pauses and holds.',
      inputSchema: {},
    },
    () => captureOutput(async () => runQueueStatus(targetDir, { json: true })),
  );

  registerNativTool(
    'queue_stop',
    {
      description: 'Ask the running queue to stop. There is no start tool: run nativ queue start --detach.',
      inputSchema: {
        now: z.boolean().optional().describe('Abort the active runs instead of waiting for them'),
      },
    },
    ({ now }) => captureOutput(async () => runQueueStop(targetDir, { now, json: true })),
  );

  registerNativTool(
    'plan_propose',
    {
      description:
        'Propose a change to one task in the plan: dependencies, notes, release a blocked task, or drop it. ' +
        'It waits for a human to approve it in a terminal; there is no tool to approve.',
      inputSchema: {
        taskId: z.string().min(1).describe('The task the change is for'),
        addDependencies: z.array(z.string()).optional().describe('Task ids to add as dependencies'),
        removeDependencies: z.array(z.string()).optional().describe('Task ids to remove from dependencies'),
        addTargetFiles: z.array(z.string()).optional().describe('Files to add to the task targetFiles'),
        notes: z.string().optional().describe('Replaces the task notes'),
        release: z.boolean().optional().describe('Move a blocked task back to pending'),
        drop: z.boolean().optional().describe('Drop the task; excludes every other change'),
        replacedBy: z.string().optional().describe('With drop: the task that replaces it'),
        reason: z.string().min(1).max(500).describe('Why the change is needed'),
        fromTask: z.string().optional().describe('The task where it came up'),
      },
    },
    async (args) => {
      const { drop, replacedBy, reason, ...rest } = args;
      const result = proposePlanChange(targetDir, {
        ...rest,
        reason,
        ...(drop ? { drop: { reason, replacedBy } } : {}),
      });
      const failed = isRefusal(result);
      const text = isRefusal(result) ? result.message : JSON.stringify(result, null, 2);
      return { content: [{ type: 'text' as const, text }], isError: failed || undefined };
    },
  );

  registerNativTool(
    'review',
    {
      description:
        'Run agent reviews of pending proposals. The reviewer decides; the caller cannot pick a verdict.',
      inputSchema: {
        ids: z.array(z.string()).optional().describe('Proposal ids to review'),
        kind: z.enum(['lesson', 'plan_change', 'style', 'escalation']).optional(),
        max: z.number().int().min(1).optional().describe('Most proposals in one run'),
        dryRun: z.boolean().optional().describe('Show what would be reviewed'),
      },
    },
    (args) => captureOutput(() => runReview(args.ids ?? [], targetDir, {
      kind: args.kind,
      max: args.max === undefined ? undefined : String(args.max),
      dryRun: args.dryRun,
      json: true,
    })),
  );

  registerNativTool(
    'digest',
    {
      description: 'Read the review digest: what agent reviews decided. Read-only; undo is for a person.',
      inputSchema: {
        unread: z.boolean().optional().describe('Only unread entries'),
        kind: z.string().optional().describe('Only this kind'),
      },
    },
    (args) => captureOutput(async () => runDigestList(targetDir, { ...args, json: true })),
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
      description: 'Merge an agent worktree branch into the base branch (enforces Safe Merge Gatekeeper unless force is true).',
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

  // ─── Workspace tools ───────────────────────────────────────────────────────

  registerNativTool(
    'init',
    {
      description: 'Scaffold the .ai/ workflow (contracts, master plan, sub-agents, directives). Never overwrites existing files.',
      inputSchema: {},
    },
    () => captureOutput(() => runInit(targetDir, { force: false })),
  );

  registerNativTool(
    'status',
    {
      description: 'Summarize execution progress across all milestones and tasks.',
      inputSchema: {},
    },
    () => captureOutput(() => runStatus(targetDir)),
  );

  registerNativTool(
    'validate',
    {
      description:
        'Read-only integrity check of the .ai/ contracts, master plan, spec references and role guides. ' +
        'Returns only problems (✖ errors, ⚠ warnings) and the verdict; an error result means a contract is missing or malformed.',
      inputSchema: {},
    },
    async () => {
      const result = await captureOutput(() => runValidate(targetDir));
      const text = result.content[0]?.type === 'text' ? result.content[0].text : '';
      const problems = text.split('\n').filter((line) => /[✖⚠]/.test(line) && !/validation failed with errors/i.test(line)).map((line) => line.trim());
      const verdict = result.isError ? 'Validation failed.' : 'All contracts are valid.';
      return { ...result, content: [{ type: 'text', text: [...problems, verdict].join('\n') }] };
    },
  );

  registerNativTool(
    'doctor',
    {
      description:
        'Read-only health check of the Claude Code integration: MCP server, hooks, permissions, agents, enforcement mode and provider availability (JSON). ' +
        'Reports drift but never repairs it; repairing is `nativ doctor --fix` in a terminal.',
      inputSchema: {},
    },
    () => captureOutput(async () => runDoctor(targetDir, { json: true }), { errorOnExitCode: false }),
  );

  // ─── Database telemetry tools (masked, structure-only) ─────────────────────

  registerNativTool(
    'db_status',
    {
      description: 'Dev/Prod database connection health, engine, latency and table count. URLs are masked; no credentials are returned.',
      inputSchema: {},
    },
    () => captureOutput(() => runDbStatus(targetDir, { json: true }), { errorOnExitCode: false }),
  );

  registerNativTool(
    'db_inspect',
    {
      description: 'Introspect live database structure (tables, columns, types, keys, indexes). Structure only; never reads row data.',
      inputSchema: {
        env: z.enum(['dev', 'prod']).optional().describe('Environment to inspect (default dev)'),
        table: z.string().optional().describe('Only return a single table or collection'),
      },
    },
    ({ env, table }) => captureOutput(() => runDbInspect(targetDir, { env: env ?? 'dev', table, json: true })),
  );

  registerNativTool(
    'db_diff',
    {
      description: 'Compute schema drift from the Dev database to .ai/db_schema.json (target "contract", default) or to Prod.',
      inputSchema: {
        target: z.enum(['contract', 'prod']).optional().describe('Comparison target (default contract)'),
      },
    },
    ({ target }) => captureOutput(() => runDbDiff(targetDir, { target: target ?? 'contract', json: true })),
  );

  // ─── Test generation ─────────────────────────────────────────────────────

  registerNativTool(
    'test_gen',
    {
      description:
        'Generate API contract and DB integrity test suites from .ai/api_contracts.json and .ai/db_schema.json (JSON result). ' +
        'Writes into the project unless dryRun is true; never overwrites files it did not generate.',
      inputSchema: {
        output: z.string().optional().describe('Output directory relative to the project (default tests/contract)'),
        framework: z.enum(TEST_FRAMEWORKS as [string, ...string[]]).optional().describe('Test framework (default vitest)'),
        baseUrl: z.string().optional().describe('Base URL the API suites call (default http://localhost:3000)'),
        dryRun: z.boolean().optional().describe('Return the generated files without writing them'),
      },
    },
    async ({ output, framework, baseUrl, dryRun }) => {
      if (output) {
        const rel = path.relative(targetDir, path.resolve(targetDir, output));
        if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) {
          return { content: [{ type: 'text', text: 'Error: output must be a subdirectory of the project.' }], isError: true };
        }
      }
      return captureOutput(() => runTestGen(targetDir, { output, framework, baseUrl, dryRun, json: true }));
    },
  );

  // ─── Synthetic Benchmark Matrix ──────────────────────────────────────────

  registerNativTool(
    'bench',
    {
      description:
        'Run synthetic evaluation benchmarks across concurrency, invariants, verifications, and telemetry (JSON report).',
      inputSchema: {
        scenario: z
          .enum(['all', 'concurrency', 'governor', 'verification', 'telemetry', 'e2e'])
          .optional()
          .describe('Target scenario to benchmark (default all)'),
        concurrency: z.number().optional().describe('Number of simulated concurrent agent workers (default 6)'),
      },
    },
    async ({ scenario, concurrency }) =>
      captureOutput(() => runBench(targetDir, { scenario, concurrency, json: true })),
  );

  registerMcpResources(server, targetDir);
  const missing = [...allowedTools].filter((t) => !registered.has(t));
  if (missing.length) throw new Error(`MCP tools in the command policy but not registered: ${missing.join(", ")}`);

  return server;
}

export async function startMcpServer(targetDirArg?: string): Promise<void> {
  // Keep stray console.log calls off stdout, which carries the JSON-RPC stream.
  console.log = console.info = console.error;

  const server = createMcpServer(targetDirArg);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`Nativ MCP server running on stdio (project: ${path.resolve(targetDirArg || process.cwd())})`);
}
