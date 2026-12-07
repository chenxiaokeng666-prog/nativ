// Records for the core commands (init, setup, status, ...) and the hook entry points.
import { InvalidArgumentError } from 'commander';
import { assignableRoles } from '../../modules/state/index.js';
import { record, type Fn } from './plan.js';
import type { CommandRecord, GroupSpec, OptionSpec } from './types.js';

type Opts = Record<string, any>;

function parseGitVisibility(value: string): 'hidden' | 'shared' {
  if (value !== 'hidden' && value !== 'shared') {
    throw new InvalidArgumentError('Use hidden or shared.');
  }
  return value;
}

function collectCli(value: string, previous: unknown): string[] {
  // Claude Code hooks are always installed, so --cli claude adds nothing.
  if (value === 'claude') return previous as string[];
  return [...(previous as string[]), value];
}

const FORCE: OptionSpec = { flags: '-f, --force', help: 'Overwrite existing specification and directive files' };
const GIT_VIS: OptionSpec = {
  flags: '--git-visibility <mode>', parser: parseGitVisibility as OptionSpec['parser'],
  help: 'Git visibility of generated files: hidden (default) or shared',
};
const CLI_NAMES: OptionSpec = {
  flags: '--cli <name>', parser: collectCli, default: [],
  help: 'Also install hooks for this CLI (gemini, codex or antigravity); repeatable',
};
const JSON_RESULT: OptionSpec = { flags: '--json', help: 'Output the result as JSON' };
const HOOK_CLI: OptionSpec = {
  flags: '--cli <name>',
  help: 'Calling CLI: claude, gemini, codex or antigravity (default: detect from the payload)',
};

export const CORE_GROUPS: GroupSpec[] = [
  { name: 'hook', description: 'Claude Code hook entry points for role enforcement' },
];

const hasBinary = async () => (await import('../../core/setup/types.js')).defaultHasBinary;
const hookMod = () => import('../hook.js');

export const CORE_FIRST_RECORDS: CommandRecord[] = [
  record({
    id: 'init', path: ['init'], usage: 'init [targetDir]', mcpTool: 'init',
    description: 'Scaffold the workflow (.ai/, AGENTS.md, directives) and the Claude Code '
      + 'configuration in the target directory',
    options: [
      FORCE,
      { flags: '--design <profile>', help: 'Design profile: nativ, taste-v1 or taste-v2' },
      GIT_VIS,
      CLI_NAMES,
    ],
    load: async () => {
      const { runInit } = await import('../init.js');
      const detectBinary = await hasBinary();
      return (dir, o) => runInit(dir as string, { ...(o as Opts), detectBinary });
    },
  }),
  record({
    id: 'setup', path: ['setup'], usage: 'setup [targetDir]',
    description: 'Write the Claude Code configuration (.mcp.json, .claude/settings.json, agents, '
      + 'AGENTS.md), merging without overwriting your own settings',
    options: [
      {
        flags: '--command <cli>',
        help: 'How Claude Code should start nativ, e.g. "npx -y @njeybe/nativ" '
          + '(default: nativ when installed globally)',
      },
      { flags: '--enforcement <mode>', help: 'Role enforcement mode: warn (default), block or off' },
      { flags: '--dry-run', help: 'Show what would change without writing anything' },
      GIT_VIS,
      { flags: '-f, --force', help: 'Also overwrite agent and directive files that were edited by hand' },
      JSON_RESULT,
    ],
    load: async () => {
      const { runSetup } = await import('../setup.js');
      return (dir, o) => runSetup(dir as string, {
        command: (o as Opts).command,
        enforcement: (o as Opts).enforcement,
        dryRun: (o as Opts).dryRun,
        force: (o as Opts).force,
        gitVisibility: (o as Opts).gitVisibility,
        json: (o as Opts).json,
      });
    },
  }),
  record({
    id: 'doctor', path: ['doctor'], usage: 'doctor [targetDir]', mcpTool: 'doctor',
    description: 'Check the Claude Code integration for drift (MCP server, hooks, permissions, agents, '
      + 'providers) and repair it with --fix',
    options: [
      { flags: '--fix', help: 'Repair missing or out-of-date files (runs setup)' },
      { flags: '--command <cli>', help: 'How Claude Code should start nativ (see setup)' },
      {
        flags: '--no-deep',
        help: 'Skip asking Claude Code itself (`claude mcp list`, a few seconds) '
          + 'whether the MCP server connects',
      },
      { flags: '--json', help: 'Output the report as JSON' },
    ],
    load: async () => {
      const { runDoctor } = await import('../doctor.js');
      return (dir, o) => runDoctor(dir as string, {
        fix: (o as Opts).fix,
        command: (o as Opts).command,
        json: (o as Opts).json,
        deep: (o as Opts).deep !== false,
      });
    },
  }),
  record({
    id: 'models', path: ['models'], usage: 'models [targetDir]',
    description: 'Show provider access, available models and the model for each role',
    options: [
      { flags: '--refresh', help: 'Ask the providers again instead of using the cache' },
      JSON_RESULT,
      { flags: '--disconnect <provider>', help: 'Remove the saved API key for a provider' },
    ],
    load: async () => {
      const { runModels, runModelsDisconnect } = await import('../models.js');
      return async (dir, o) => {
        if ((o as Opts).disconnect) return runModelsDisconnect((o as Opts).disconnect, dir as string);
        return runModels(dir as string, { refresh: (o as Opts).refresh, json: (o as Opts).json });
      };
    },
  }),
  record({
    id: 'update', path: ['update'], usage: 'update [targetDir]',
    description: 'Refresh directives, role guides and the Claude Code configuration to the latest '
      + 'templates. Files you edited are kept; contracts and the plan are never touched',
    options: [
      { flags: '-f, --force', help: 'Also replace directive and role-guide files that were edited by hand' },
      GIT_VIS,
      CLI_NAMES,
    ],
    load: async () => {
      const { runUpdate } = await import('../update.js');
      const detectBinary = await hasBinary();
      return (dir, o) => runUpdate(dir as string, {
        force: (o as Opts).force,
        gitVisibility: (o as Opts).gitVisibility,
        cli: (o as Opts).cli,
        detectBinary,
      });
    },
  }),
  record({
    id: 'status', path: ['status'], usage: 'status [targetDir]', mcpTool: 'status',
    description: 'Inspect current execution progress and telemetry from .ai/master_plan.json',
    options: [
      { flags: '-t, --telemetry', help: 'Display token usage, duration, and cost estimation telemetry' },
      { flags: '--json', help: 'Output project status and telemetry as JSON (compact)' },
      { flags: '--full', help: 'With --json, include every milestone task and per-task telemetry' },
    ],
    load: async () => (await import('../status.js')).runStatus as Fn,
  }),
  record({
    id: 'watch', path: ['watch'], usage: 'watch [targetDir]',
    description: 'Watch agent activity live: lanes, status and recent events',
    options: [
      { flags: '--plain', help: 'Print one line per new event (default when not a terminal)' },
      { flags: '--json', help: 'Print each new event as stored, one per line' },
      { flags: '--task <id>', help: "Only this task's lanes and events" },
      { flags: '--window <minutes>', help: 'Lane window in minutes, 1 to 1440', default: '30' },
    ],
    load: async () => (await import('../watch.js')).runWatch as Fn,
  }),
  record({
    id: 'validate', path: ['validate'], usage: 'validate [targetDir]', mcpTool: 'validate',
    description: 'Verify integrity of all .ai contracts, schemas, and agent profiles',
    options: [
      { flags: '--strict', help: 'Also run the plan check on every open task and exit 1 on a finding' },
    ],
    load: async () => (await import('../validate.js')).runValidate as Fn,
  }),
  record({
    id: 'tasks', path: ['tasks'], usage: 'tasks [targetDir]',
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
      const { runTaskList } = await import('../task.js');
      return (dir, o) => runTaskList(dir as string, { ...(o as Opts), brief: !(o as Opts).full });
    },
  }),
  record({
    id: 'verify', path: ['verify'], usage: 'verify [taskId] [targetDir]', mcpTool: 'verify',
    description: 'Execute task verification commands to prevent regressions and validate build health',
    options: [
      { flags: '-a, --all', help: 'Run verification commands for all completed tasks in the project' },
      { flags: '-m, --milestone <id>', help: 'Run verification commands for all tasks in a specific milestone' },
      { flags: '--json', help: 'Output verification telemetry as JSON' },
      {
        flags: '--timeout <ms>', parser: (v: string) => parseInt(v),
        help: 'Execution timeout in milliseconds per command (default 120000)',
      },
      { flags: '--isolation <mode>', help: 'Run checks in place (none) or in a clean copy (clean)' },
      { flags: '--clean', help: 'Short for --isolation clean' },
    ],
    load: async () => (await import('../verify.js')).runVerify as Fn,
  }),
  record({
    id: 'bench', path: ['bench'], usage: 'bench [targetDir]', mcpTool: 'bench',
    description: 'Run synthetic evaluation benchmarks across concurrency, invariants, verifications, '
      + 'and telemetry',
    options: [
      {
        flags: '-s, --scenario <scenario>', default: 'all',
        help: 'Target scenario to benchmark (concurrency, governor, verification, telemetry, e2e, all)',
      },
      {
        flags: '-c, --concurrency <number>', parser: (v: string) => parseInt(v),
        help: 'Number of simulated concurrent agent workers',
      },
      { flags: '-o, --output <file>', help: 'Path to write the JSON benchmark report' },
      { flags: '--json', help: 'Output raw benchmark metrics as JSON' },
    ],
    load: async () => (await import('../bench.js')).runBench as Fn,
  }),
];

export const CORE_MID_RECORDS: CommandRecord[] = [
  record({
    id: 'scorecard', path: ['scorecard'], usage: 'scorecard [targetDir]', mcpTool: 'scorecard',
    description: 'First try, scope, cost and quality per role and model',
    options: [
      { flags: '--by <by>', help: 'role, model or both (default both)' },
      { flags: '--milestone <id>', help: 'Only this milestone' },
      { flags: '--since <date>', help: 'Only events from this day (YYYY-MM-DD)' },
      { flags: '--task <id>', help: 'One task with every attempt' },
      { flags: '--json', help: 'Output as JSON' },
    ],
    load: async () => (await import('../scorecard.js')).runScorecard as Fn,
  }),
  record({
    id: 'stop', path: ['stop'], usage: 'stop [targetDir]',
    description: 'Ask chat-run agents to stop writing (runner children ignore it)',
    options: [
      { flags: '--task <id>', help: 'Only the lane holding this task' },
      { flags: '--clear', help: 'Remove the stop flag' },
    ],
    load: async () => (await import('../stop.js')).runStop as Fn,
  }),
];

export const HOOK_RECORDS: CommandRecord[] = [
  record({
    id: 'hook.check', path: ['hook', 'check'], usage: 'check [targetDir]',
    description: 'PreToolUse hook: read the tool call from stdin and warn or deny writes outside '
      + 'the active task scope',
    options: [HOOK_CLI],
    load: async () => {
      const { runHookCheck } = await hookMod();
      return (dir, o) => runHookCheck(dir as string, { cli: (o as Opts).cli });
    },
  }),
  record({
    id: 'hook.context', path: ['hook', 'context'], usage: 'context [targetDir]',
    description: 'SessionStart hook: print a short orientation for a new CLI session',
    options: [HOOK_CLI],
    load: async () => {
      const { readHookPayload } = await hookMod();
      const { runSessionContext } = await import('../../core/setup-assets.js');
      return async (dir, o) => {
        const payload = await readHookPayload();
        runSessionContext(dir as string, undefined, { dialect: (o as Opts).cli, payload });
      };
    },
  }),
  record({
    id: 'hook.event', path: ['hook', 'event'], usage: 'event [targetDir]',
    description: 'Hook entry: record one activity event from the payload on stdin',
    options: [HOOK_CLI],
    load: async () => {
      const { runHookEvent } = await import('../hook-event.js');
      return (dir, o) => runHookEvent(dir as string, (o as Opts).cli);
    },
  }),
  record({
    id: 'hook.inbox', path: ['hook', 'inbox'], usage: 'inbox [targetDir]',
    description: 'Hook entry: print pending owner messages in the calling CLI context format',
    options: [HOOK_CLI],
    load: async () => {
      const { readHookPayload } = await hookMod();
      const { runHookInbox } = await import('../hook-inbox.js');
      return async (dir, o) => {
        const payload = await readHookPayload();
        runHookInbox(dir as string, { payload, cli: (o as Opts).cli });
      };
    },
  }),
  record({
    id: 'hook.status', path: ['hook', 'status'], usage: 'status [targetDir]',
    description: 'Show the enforcement mode, role and active task scope',
    options: [{ flags: '--json', help: 'Output status as JSON' }, HOOK_CLI],
    load: async () => {
      const { runHookStatus } = await hookMod();
      return (dir, o) => runHookStatus(dir as string, { json: (o as Opts).json });
    },
  }),
];

export const STUDIO_RECORDS: CommandRecord[] = [
  record({
    id: 'studio', path: ['studio'], usage: 'studio [targetDir]',
    description: 'Launch the local Nativ DB Studio web dashboard (alias for `db ui`)',
    options: [
      { flags: '-p, --port <port>', help: 'Port to listen on (default 4983)' },
      { flags: '--no-open', help: 'Do not open the browser automatically' },
    ],
    load: async () => (await import('../registry.js')).runDbUi as Fn,
  }),
];

// Tools that exist only over MCP: no CLI command.
export const MCP_ONLY_RECORDS: CommandRecord[] = [
  {
    id: 'inbox', mcpTool: 'inbox', humanOnly: false, roles: assignableRoles(),
    load: async () => { throw new Error('inbox has no CLI handler'); },
  },
];
