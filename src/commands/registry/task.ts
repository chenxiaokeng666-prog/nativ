// Records for the task, worktree, finding and escalation commands.
import { assignableRoles, ROLE_TABLE } from '../../modules/state/index.js';
import type { CommandHandler, CommandRecord, GroupSpec, OptionSpec } from './types.js';

type Args = unknown[];
type Fn = (...a: Args) => unknown;

const JSON_OPT: OptionSpec = { flags: '--json', help: 'Output as JSON' };
const INT = (value: string): number => parseInt(value);
const collect = (value: string, prev: unknown = []): string[] => [...(prev as string[]), value];
const SKIP_PLAN: OptionSpec = {
  flags: '--skip-plan-check',
  help: 'Person only: start or add the task even though the plan check refuses it',
};
const ISOLATION: OptionSpec = {
  flags: '--isolation <mode>', help: 'Run checks in place (none) or in a clean copy (clean)',
};
const ISOLATION_ONE: OptionSpec = {
  flags: '--isolation <mode>', help: 'Run the check in place (none) or in a clean copy (clean)',
};
const CLEAN: OptionSpec = { flags: '--clean', help: 'Short for --isolation clean' };

interface Def {
  id: string;
  path: string[];
  usage: string;
  description: string;
  options?: OptionSpec[];
  aliases?: string[];
  load: () => Promise<Fn>;
  mcpTool?: string;
  humanOnly?: boolean;
  roles?: string[];
}

function record(def: Def): CommandRecord {
  const humanOnly = def.humanOnly ?? false;
  return {
    id: def.id,
    cli: {
      path: def.path,
      usage: def.usage,
      description: def.description,
      aliases: def.aliases,
      options: def.options ?? [],
    },
    mcpTool: def.mcpTool ?? null,
    humanOnly,
    roles: humanOnly ? [] : def.roles ?? assignableRoles(),
    load: async () => (await def.load()) as CommandHandler,
  };
}

const taskMod = () => import('../task.js');
const worktreeMod = () => import('../worktree.js');
const findingMod = () => import('../finding.js');

export const TASK_GROUPS: GroupSpec[] = [
  {
    name: 'task',
    description: 'Manage task lifecycle and JIT context slicing in .ai/master_plan.json',
  },
  { name: 'finding', description: 'File and list findings about completed work (no free text is stored)' },
  { name: 'escalation', description: 'Architect escalation verbs' },
  { name: 'worktree', description: 'Manage isolated git worktrees for parallel agent execution' },
];

export const TASK_RECORDS: CommandRecord[] = [
  record({
    id: 'task.list', path: ['task', 'list'], usage: 'list [targetDir]', mcpTool: 'task_list',
    description: 'List all project tasks with optional filters (--available, --status, --milestone, --json)',
    options: [
      { flags: '-a, --available', help: 'Show only available unblocked tasks ready for execution' },
      { flags: '-s, --status <status>', help: 'Filter tasks by status (pending, in_progress, completed, blocked)' },
      { flags: '-m, --milestone <id>', help: 'Filter tasks by milestone ID or name' },
      { flags: '--fast-path', help: 'Show only fast-path tasks' },
      { flags: '--json', help: 'Output filtered tasks as JSON (a summary per task)' },
      { flags: '--full', help: 'With --json, include every task field' },
    ],
    load: async () => {
      const { runTaskList } = await taskMod();
      return (dir, options) => runTaskList(dir as string, { ...(options as object), brief: !(options as any).full });
    },
  }),
  record({
    id: 'task.add', path: ['task', 'add'], usage: 'add <title> [targetDir]', mcpTool: 'task_add',
    description: 'Append a task to .ai/master_plan.json with an auto-incremented ID (planned or --fast-path track)',
    options: [
      {
        flags: '-m, --milestone <id>',
        help: 'Target milestone ID or name (default: active milestone, or the fast-path milestone with --fast-path)',
      },
      { flags: '-a, --agent <name>', help: 'Assigned sub-agent (default backend)' },
      { flags: '-v, --verify <command>', help: 'Verification command run by the task complete gatekeeper' },
      { flags: '-f, --files <paths>', help: 'Comma-separated target files' },
      { flags: '-d, --description <text>', help: 'Task description' },
      {
        flags: '--fast-path',
        help: 'Route to the fast-path milestone (created on first use) and flag the task as fast path',
      },
      { flags: '--deps <ids>', help: 'Comma-separated dependency task IDs' },
      { flags: '--spec-refs <refs>', help: 'Comma-separated spec anchors, e.g. ui_specs.md#appointment-list' },
      { flags: '--complexity <level>', help: 'Task complexity: simple, standard or complex' },
      { flags: '--kind <kind>', help: 'Verification kind: unit, integration, static-config, docs, probe or manual' },
      { flags: '--notes <text>', help: 'Task notes (required with --kind manual)' },
      {
        flags: '--accept <text>', parser: collect,
        help: 'Acceptance ("done when") line; repeatable, each value kept whole',
      },
      {
        flags: '--fixes <taskId:reason>', parser: collect,
        help: 'Task this one fixes, reason regression, finding or gap; repeatable',
      },
      {
        flags: '--retires-tests <paths>',
        help: 'Comma-separated tests/ files to retire; filed as a plan change, '
          + 'so deleting them stays blocked until approved',
      },
      { flags: '--new-milestone <name>', help: 'Create the next milestone with this name and add the task to it' },
      { flags: '--force', help: 'With --new-milestone, allow it while a planned milestone is still open' },
      { flags: '--verify-timeout <ms>', help: 'Gate time limit in ms, 1000 to 3600000', parser: INT },
      SKIP_PLAN,
      { flags: '--json', help: 'Output the created task as JSON' },
    ],
    load: async () => (await taskMod()).runTaskAdd as Fn,
  }),
  record({
    id: 'task.next', path: ['task', 'next'], usage: 'next [targetDir]', mcpTool: 'task_next',
    description: 'Inspect the next executable task and its JIT contract slice',
    options: [{ flags: '--json', help: 'Output task information as JSON' }],
    load: async () => (await taskMod()).runTaskNext as Fn,
  }),
  record({
    id: 'task.show', path: ['task', 'show'], usage: 'show <taskId> [targetDir]', mcpTool: 'task_show',
    description: 'Show one task in full, from the plan or from its archive file',
    options: [{ flags: '--json', help: 'Output the task as JSON' }],
    load: async () => (await import('../task/task-show.js')).runTaskShow as Fn,
  }),
  record({
    id: 'task.start', path: ['task', 'start'], usage: 'start <taskId> [targetDir]', mcpTool: 'task_start',
    description: 'Claim a pending task whose dependencies are done and mark it in_progress',
    options: [
      { flags: '--agent <id>', help: 'Who claims the task (default: $NATIV_AGENT_ID)' },
      { flags: '--force', help: 'Human override: start a blocked task or one with unfinished dependencies' },
      SKIP_PLAN,
    ],
    load: async () => {
      const { runTaskStart } = await taskMod();
      return (taskId, dir, o) => runTaskStart(taskId as string, dir as string, {
        agent: (o as any).agent,
        force: (o as any).force,
        skipPlanCheck: (o as any).skipPlanCheck,
      });
    },
  }),
  record({
    id: 'task.complete', path: ['task', 'complete'], usage: 'complete <taskId> [targetDir]',
    mcpTool: 'task_complete',
    description: 'Mark a task as completed (executes verification command unless --no-verify is passed)',
    options: [
      { flags: '-n, --notes <notes>', help: 'Completion notes or summary' },
      { flags: '--no-verify', help: 'Skip automated verification command execution', humanOnly: true },
      { flags: '--timeout <ms>', help: 'Verification execution timeout in milliseconds', parser: INT },
      ISOLATION_ONE,
      CLEAN,
    ],
    load: async () => {
      const { runTaskComplete } = await taskMod();
      return (taskId, dir, o) => runTaskComplete(taskId as string, dir as string, {
        isolation: (o as any).clean ? 'clean' : (o as any).isolation,
        notes: (o as any).notes,
        skipVerify: (o as any).verify === false,
        timeout: (o as any).timeout,
      });
    },
  }),
  record({
    id: 'task.verify', path: ['task', 'verify'], usage: 'verify [taskId] [targetDir]',
    description: 'Execute task verification commands to prevent regressions and validate build health',
    options: [
      { flags: '-a, --all', help: 'Run verification commands for all completed tasks in the project' },
      { flags: '-m, --milestone <id>', help: 'Run verification commands for all tasks in a specific milestone' },
      { flags: '--json', help: 'Output verification telemetry as JSON' },
      { flags: '--timeout <ms>', help: 'Execution timeout in milliseconds per command (default 120000)', parser: INT },
      ISOLATION,
      CLEAN,
    ],
    load: async () => (await import('../verify.js')).runVerify as Fn,
  }),
  record({
    id: 'task.reclaim', path: ['task', 'reclaim'], usage: 'reclaim [taskId] [targetDir]',
    mcpTool: 'task_reclaim',
    description: 'Put in_progress tasks whose agent stopped back to pending '
      + '(claims older than --older-than hours)',
    options: [
      {
        flags: '--older-than <hours>', parser: (v: string) => parseFloat(v),
        help: 'Age at which a claim counts as abandoned (default 4)',
      },
      { flags: '--dry-run', help: 'List what would be reclaimed without changing the plan' },
      { flags: '--force', help: 'Human override: reclaim the named task even though its claim is fresh' },
      { flags: '--json', help: 'Output the result as JSON' },
    ],
    load: async () => {
      const { runTaskReclaim } = await taskMod();
      return (taskId, dir, o) => runTaskReclaim(taskId as string, dir as string, {
        olderThan: (o as any).olderThan,
        dryRun: (o as any).dryRun,
        force: (o as any).force,
        json: (o as any).json,
      });
    },
  }),
  record({
    id: 'task.block', path: ['task', 'block'], usage: 'block <taskId> [targetDir]', mcpTool: 'task_block',
    description: 'Mark a task as blocked with a required reason',
    options: [{ flags: '-r, --reason <reason>', help: 'Reason why the task is blocked', required: true }],
    load: async () => {
      const { runTaskBlock } = await taskMod();
      return (taskId, dir, o) => runTaskBlock(taskId as string, (o as any).reason, dir as string);
    },
  }),
  record({
    id: 'task.escalate', path: ['task', 'escalate'], usage: 'escalate <taskId> [targetDir]',
    mcpTool: 'task_escalate',
    description: 'Escalate an architectural/contract blocker to the Architect role (.ai/escalation.json)',
    options: [
      {
        flags: '-t, --type <type>',
        help: 'Escalation type (contract_drift, schema_flaw, missing_credential, '
          + 'dependency_conflict, architectural_ambiguity)',
      },
      { flags: '-d, --details <details>', help: 'Detailed explanation of the blocker' },
      { flags: '-a, --affected <contracts>', help: 'Comma-separated affected contracts' },
    ],
    load: async () => (await taskMod()).runTaskEscalate as Fn,
  }),
  record({
    id: 'task.propose-patch', path: ['task', 'propose-patch'], usage: 'propose-patch <taskId> [targetDir]',
    mcpTool: 'task_propose_patch',
    description: 'Propose a modification to .ai/db_schema.json or .ai/api_contracts.json '
      + 'through the Contract Governor',
    options: [
      { flags: '--target <target>', help: 'Target contract (db_schema or api_contracts)', required: true },
      { flags: '--op <operation>', help: 'Operation (ADD, ALTER, DROP, RENAME)', required: true },
      {
        flags: '--path <path>', required: true,
        help: 'Dot-notation or pointer path to modify (e.g. users.columns.status)',
      },
      { flags: '--value <jsonOrString>', help: 'Value or schema definition to apply' },
      { flags: '-r, --reason <reason>', help: 'Technical rationale for proposing this patch', required: true },
      { flags: '--base-hash <hash>', help: 'Base schema hash to prevent concurrent dirty writes' },
      { flags: '--json', help: 'Output evaluation verdict as JSON' },
    ],
    load: async () => {
      const { runTaskProposePatch } = await taskMod();
      return (taskId, dir, o) => runTaskProposePatch(dir as string, {
        taskId: taskId as string,
        target: (o as any).target,
        operation: (o as any).op,
        path: (o as any).path,
        value: (o as any).value,
        reason: (o as any).reason,
        baseHash: (o as any).baseHash,
        json: (o as any).json,
      });
    },
  }),
  record({
    id: 'task.unlock', path: ['task', 'unlock'], usage: 'unlock <taskId> [targetDir]', humanOnly: true,
    description: 'Emergency override: let the task edit files outside its targetFiles '
      + '(contracts and secrets stay protected)',
    options: [
      { flags: '-r, --reason <reason>', help: 'Why enforcement is being lifted' },
      { flags: '--revoke', help: 'Re-lock the task to its target files' },
    ],
    load: async () => {
      const { runTaskUnlock } = await taskMod();
      return (taskId, dir, o) => runTaskUnlock(taskId as string, dir as string, {
        reason: (o as any).reason,
        revoke: (o as any).revoke,
      });
    },
  }),
];

export const FINDING_RECORDS: CommandRecord[] = [
  record({
    id: 'finding.add', path: ['finding', 'add'], usage: 'add <taskId> [targetDir]', mcpTool: 'finding_add',
    description: 'File one finding against a task',
    options: [
      {
        flags: '--kind <kind>', required: true,
        help: 'defect, missed-criteria, contract, test-gap, security or style',
      },
      { flags: '--severity <severity>', help: 'high, medium or low', required: true },
      { flags: '--file <path>', help: 'File the finding is about' },
    ],
    load: async () => (await findingMod()).runFindingAdd as Fn,
  }),
  record({
    id: 'finding.list', path: ['finding', 'list'], usage: 'list [targetDir]',
    description: 'List filed findings',
    options: [{ flags: '--task <id>', help: 'Only findings for this task' }, JSON_OPT],
    load: async () => (await findingMod()).runFindingList as Fn,
  }),
];

export const ESCALATION_RECORDS: CommandRecord[] = [
  record({
    id: 'escalation.resolve', path: ['escalation', 'resolve'], usage: 'resolve <escId> [targetDir]',
    description: 'Resolve an escalation, recorded in the review digest with undo',
    options: [
      { flags: '--notes <text>', help: 'Resolution notes (required)' },
      { flags: '--release', help: 'Also release the blocked task' },
      { flags: '--json', help: 'Output the result as JSON' },
    ],
    roles: ROLE_TABLE.filter((r) => r.verbs.includes('escalation resolve')).map((r) => r.id),
    load: async () => (await import('../escalation.js')).runEscalationResolve as Fn,
  }),
];

const WORKTREE_JSON: OptionSpec = { flags: '--json', help: 'Output result as JSON' };

export const WORKTREE_RECORDS: CommandRecord[] = [
  record({
    id: 'worktree.create', path: ['worktree', 'create'], usage: 'create <taskId> [targetDir]',
    mcpTool: 'worktree_create',
    description: 'Create an isolated git worktree branch for a task with mounted .ai/ contracts',
    options: [WORKTREE_JSON],
    load: async () => (await worktreeMod()).runWorktreeCreate as Fn,
  }),
  record({
    id: 'worktree.list', path: ['worktree', 'list'], usage: 'list [targetDir]', mcpTool: 'worktree_list',
    description: 'List active agent git worktrees',
    options: [{ flags: '--json', help: 'Output worktree list as JSON' }],
    load: async () => (await worktreeMod()).runWorktreeList as Fn,
  }),
  record({
    id: 'worktree.merge', path: ['worktree', 'merge'], usage: 'merge <taskId> [targetDir]',
    mcpTool: 'worktree_merge',
    description: 'Merge and cleanup an agent git worktree branch (Safe Merge Gatekeeper enforced)',
    options: [{ flags: '-f, --force', help: 'Bypass Safe Merge Gatekeeper checks' }, WORKTREE_JSON],
    load: async () => (await worktreeMod()).runWorktreeMerge as Fn,
  }),
  record({
    id: 'worktree.remove', path: ['worktree', 'remove'], usage: 'remove <taskId> [targetDir]',
    mcpTool: 'worktree_remove', aliases: ['cleanup'],
    description: 'Safely remove an agent worktree and discard its branch without merging',
    options: [{ flags: '-f, --force', help: 'Force removal of worktree and branch' }, WORKTREE_JSON],
    load: async () => (await worktreeMod()).runWorktreeRemove as Fn,
  }),
];
