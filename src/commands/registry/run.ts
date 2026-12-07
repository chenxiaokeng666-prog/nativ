// Records for the db, queue, runs and mcp commands. Loaders go through the lazy wrappers.
import { InvalidArgumentError } from 'commander';
import { assignableRoles } from '../../modules/state/index.js';
import type { CommandHandler, CommandRecord, GroupSpec, OptionSpec } from './types.js';

type Wrappers = typeof import('../registry.js');

function positiveInt(value: string): number {
  const count = Number(value);
  if (!Number.isInteger(count) || count < 1) throw new InvalidArgumentError('Use a whole number of 1 or more.');
  return count;
}

const JSON_OPT: OptionSpec = { flags: '--json', help: 'Output as JSON' };

interface Def {
  id: string;
  path: string[];
  usage: string;
  description: string;
  options?: OptionSpec[];
  aliases?: string[];
  fn: keyof Wrappers;
  mcpTool?: string;
  humanOnly?: boolean;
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
    roles: humanOnly ? [] : assignableRoles(),
    load: async () => (await import('../registry.js'))[def.fn] as CommandHandler,
  };
}

export const RUN_GROUPS: GroupSpec[] = [
  {
    name: 'queue',
    description: 'Run the plan in the background: parallel workers, merges, milestone checks',
  },
  { name: 'runs', description: 'Recorded agent runs: list them and replay one step by step' },
  {
    name: 'db',
    description: 'Database telemetry, schema introspection, drift detection, and the local DB Studio '
      + '(credentials never leave this process)',
  },
];

export const QUEUE_RECORDS: CommandRecord[] = [
  record({
    id: 'queue.start', path: ['queue', 'start'], usage: 'start [targetDir]', fn: 'runQueueStart',
    description: 'Start the queue (holds the orchestrator lock until it stops)',
    options: [
      { flags: '--concurrency <n>', help: 'Workers at once, 1 to 8' },
      { flags: '--engine <engine>', help: 'cli or native' },
      { flags: '--detach', help: 'Run as a background process and return its pid' },
    ],
  }),
  record({
    id: 'queue.stop', path: ['queue', 'stop'], usage: 'stop [targetDir]', fn: 'runQueueStop',
    mcpTool: 'queue_stop', description: 'Ask the running queue to stop',
    options: [{ flags: '--now', help: 'Abort the active runs instead of waiting' }],
  }),
  record({
    id: 'queue.pause', path: ['queue', 'pause'], usage: 'pause [targetDir]', fn: 'runQueuePause',
    description: 'Pause the running queue after its active runs, or resume it',
    options: [
      { flags: '--resume', help: 'Clear the pause request' },
      { flags: '--after-step', help: 'Also stop live agents after their current step' },
      JSON_OPT,
    ],
  }),
  record({
    id: 'queue.status', path: ['queue', 'status'], usage: 'status [targetDir]', fn: 'runQueueStatus',
    mcpTool: 'queue_status', description: 'Show the running queue', options: [JSON_OPT],
  }),
];

export const RUNS_RECORDS: CommandRecord[] = [
  record({
    id: 'runs.list', path: ['runs', 'list'], usage: 'list [targetDir]', fn: 'runRunsList',
    description: 'List recorded runs, newest first',
    options: [
      { flags: '-t, --task <taskId>', help: 'Only runs of this task' },
      { flags: '-n, --limit <count>', help: 'How many runs to show (default 20)', parser: positiveInt },
      JSON_OPT,
    ],
  }),
  record({
    id: 'runs.show', path: ['runs', 'show'], usage: 'show <run> [targetDir]', fn: 'runRunsShow',
    aliases: ['replay'],
    description: 'Replay one run: what the agent said, which tools it called and what came back '
      + '(a task id shows its latest run)',
    options: [
      { flags: '--full', help: 'Show complete tool output and inputs instead of the first lines' },
      { flags: '--json', help: 'Output the recorded events as JSON' },
    ],
  }),
];

export const DB_RECORDS: CommandRecord[] = [
  record({
    id: 'db.status', path: ['db', 'status'], usage: 'status [targetDir]', fn: 'runDbStatus',
    mcpTool: 'db_status',
    description: 'Show Dev/Prod connection health, engine, ping latency, and table count (masked URLs only)',
    options: [{ flags: '--json', help: 'Output status as JSON' }],
  }),
  record({
    id: 'db.inspect', path: ['db', 'inspect'], usage: 'inspect [targetDir]', fn: 'runDbInspect',
    mcpTool: 'db_inspect',
    description: 'Print introspected table structures (columns, types, keys, indexes)',
    options: [
      { flags: '-e, --env <env>', help: 'Environment to inspect (dev or prod)', default: 'dev' },
      { flags: '-t, --table <name>', help: 'Only show a single table' },
      { flags: '--json', help: 'Output schema as JSON' },
    ],
  }),
  record({
    id: 'db.diff', path: ['db', 'diff'], usage: 'diff [targetDir]', fn: 'runDbDiff',
    mcpTool: 'db_diff',
    description: 'Compute schema drift from Dev to Prod (or to .ai/db_schema.json with --target contract)',
    options: [
      { flags: '--target <target>', help: 'Comparison target (prod or contract)', default: 'prod' },
      { flags: '--json', help: 'Output diff as JSON' },
      { flags: '--exit-code', help: 'Exit with code 1 when drift is detected (for CI)' },
    ],
  }),
  record({
    id: 'db.sync', path: ['db', 'sync'], usage: 'sync [targetDir]', fn: 'runDbSync', humanOnly: true,
    description: 'Export a live schema (structure only) into .ai/db_schema.json; previews unless --yes is given',
    options: [
      { flags: '-s, --source <env>', help: 'Source environment (dev or prod)', default: 'dev' },
      { flags: '-y, --yes', help: 'Write .ai/db_schema.json instead of previewing' },
    ],
  }),
  record({
    id: 'db.ui', path: ['db', 'ui'], usage: 'ui [targetDir]', fn: 'runDbUi',
    description: 'Launch the local Nativ DB Studio web dashboard',
    options: [
      { flags: '-p, --port <port>', help: 'Port to listen on (default 4983)' },
      { flags: '--no-open', help: 'Do not open the browser automatically' },
    ],
  }),
];

export const MCP_RECORDS: CommandRecord[] = [
  record({
    id: 'mcp', path: ['mcp'], usage: 'mcp [targetDir]', fn: 'runMcp',
    description: 'Run the native MCP (Model Context Protocol) server over stdio, '
      + 'exposing nativ tools and .ai/ contract resources',
  }),
];

export const RUN_RECORDS: CommandRecord[] = [
  ...QUEUE_RECORDS, ...RUNS_RECORDS, ...DB_RECORDS, ...MCP_RECORDS,
];
