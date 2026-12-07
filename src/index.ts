import { Command, InvalidArgumentError } from 'commander';
import { runInit } from './commands/init.js';
import { runStatus } from './commands/status.js';
import { runValidate } from './commands/validate.js';
import { runTaskList } from './commands/task.js';
import { runHookCheck, runHookStatus, readHookPayload } from './commands/hook.js';
import { runSetup } from './commands/setup.js';
import { runDoctor } from './commands/doctor.js';
import { runModels, runModelsDisconnect } from './commands/models.js';
import { runSessionContext } from './core/setup-assets.js';
import { runUpdate } from './commands/update.js';
import { defaultHasBinary } from './core/setup/types.js';
import { runVerify } from './commands/verify.js';
import { runBench } from './commands/bench.js';
import { runScorecard } from './commands/scorecard.js';
import { runStop } from './commands/stop.js';
import { MILESTONE_GROUPS, MILESTONE_RECORDS } from './commands/milestone.js';
import { runDbUi } from './commands/registry.js';
import {
  LEARN_RECORDS,
  PLAN_GROUPS,
  PLAN_RECORDS,
  STYLE_RECORDS,
} from './commands/registry/plan.js';
import {
  CHECK_RECORDS,
  DESIGN_RECORDS,
  DIGEST_RECORDS,
  NOTIFY_RECORDS,
  PROFILE_RECORDS,
  REVIEW_GROUPS,
  REVIEW_RECORDS,
  TEST_RECORDS,
  TRIAGE_RECORDS,
} from './commands/registry/review.js';
import { buildCli } from './commands/registry/build-cli.js';
import {
  DB_RECORDS,
  MCP_RECORDS,
  QUEUE_RECORDS,
  RUNS_RECORDS,
  RUN_GROUPS,
} from './commands/registry/run.js';
import {
  ESCALATION_RECORDS,
  FINDING_RECORDS,
  TASK_GROUPS,
  TASK_RECORDS,
  WORKTREE_RECORDS,
} from './commands/registry/task.js';
import { packageVersion } from './core/version.js';
import { registerContractUndo } from './modules/contracts/index.js';

function parseGitVisibility(value: string): 'hidden' | 'shared' {
  if (value !== 'hidden' && value !== 'shared') {
    throw new InvalidArgumentError('Use hidden or shared.');
  }
  return value;
}

function collectCli(value: string, previous: string[]): string[] {
  // Claude Code hooks are always installed, so --cli claude adds nothing.
  if (value === 'claude') return previous;
  return [...previous, value];
}

const CLI_NAMES_HELP = 'Also install hooks for this CLI (gemini, codex or antigravity); repeatable';

export function createProgram(): Command {
  const program = new Command();

  program
    .name('nativ')
    .description('Role-based multi-agent workflow harness: Claude Code by default, other AI agents pluggable')
    .version(packageVersion());

  program
    .command('init [targetDir]')
    .description('Scaffold the workflow (.ai/, AGENTS.md, directives) and the Claude Code configuration in the target directory')
    .option('-f, --force', 'Overwrite existing specification and directive files')
    .option('--design <profile>', 'Design profile: nativ, taste-v1 or taste-v2')
    .option('--git-visibility <mode>', 'Git visibility of generated files: hidden (default) or shared', parseGitVisibility)
    .option('--cli <name>', CLI_NAMES_HELP, collectCli, [])
    .action(async (targetDir, options) => {
      await runInit(targetDir, { ...options, detectBinary: defaultHasBinary });
    });

  program
    .command('setup [targetDir]')
    .description('Write the Claude Code configuration (.mcp.json, .claude/settings.json, agents, AGENTS.md), merging without overwriting your own settings')
    .option('--command <cli>', 'How Claude Code should start nativ, e.g. "npx -y @njeybe/nativ" (default: nativ when installed globally)')
    .option('--enforcement <mode>', 'Role enforcement mode: warn (default), block or off')
    .option('--dry-run', 'Show what would change without writing anything')
    .option('--git-visibility <mode>', 'Git visibility of generated files: hidden (default) or shared', parseGitVisibility)
    .option('-f, --force', 'Also overwrite agent and directive files that were edited by hand')
    .option('--json', 'Output the result as JSON')
    .action(async (targetDir, options) => {
      await runSetup(targetDir, { command: options.command, enforcement: options.enforcement, dryRun: options.dryRun, force: options.force, gitVisibility: options.gitVisibility, json: options.json });
    });

  program
    .command('doctor [targetDir]')
    .description('Check the Claude Code integration for drift (MCP server, hooks, permissions, agents, providers) and repair it with --fix')
    .option('--fix', 'Repair missing or out-of-date files (runs setup)')
    .option('--command <cli>', 'How Claude Code should start nativ (see setup)')
    .option('--no-deep', 'Skip asking Claude Code itself (`claude mcp list`, a few seconds) whether the MCP server connects')
    .option('--json', 'Output the report as JSON')
    .action(async (targetDir, options) => {
      await runDoctor(targetDir, { fix: options.fix, command: options.command, json: options.json, deep: options.deep !== false });
    });

  program
    .command('models [targetDir]')
    .description('Show provider access, available models and the model for each role')
    .option('--refresh', 'Ask the providers again instead of using the cache')
    .option('--json', 'Output the result as JSON')
    .option('--disconnect <provider>', 'Remove the saved API key for a provider')
    .action(async (targetDir, options) => {
      if (options.disconnect) {
        await runModelsDisconnect(options.disconnect, targetDir);
        return;
      }
      await runModels(targetDir, { refresh: options.refresh, json: options.json });
    });

  program
    .command('update [targetDir]')
    .description('Refresh directives, role guides and the Claude Code configuration to the latest templates. Files you edited are kept; contracts and the plan are never touched')
    .option('-f, --force', 'Also replace directive and role-guide files that were edited by hand')
    .option('--git-visibility <mode>', 'Git visibility of generated files: hidden (default) or shared', parseGitVisibility)
    .option('--cli <name>', CLI_NAMES_HELP, collectCli, [])
    .action(async (targetDir, options) => {
      await runUpdate(targetDir, {
        force: options.force,
        gitVisibility: options.gitVisibility,
        cli: options.cli,
        detectBinary: defaultHasBinary,
      });
    });

  program
    .command('status [targetDir]')
    .description('Inspect current execution progress and telemetry from .ai/master_plan.json')
    .option('-t, --telemetry', 'Display token usage, duration, and cost estimation telemetry')
    .option('--json', 'Output project status and telemetry as JSON (compact)')
    .option('--full', 'With --json, include every milestone task and per-task telemetry')
    .action(async (targetDir, options) => {
      await runStatus(targetDir, options);
    });

  program
    .command('watch [targetDir]')
    .description('Watch agent activity live: lanes, status and recent events')
    .option('--plain', 'Print one line per new event (default when not a terminal)')
    .option('--json', 'Print each new event as stored, one per line')
    .option('--task <id>', 'Only this task\'s lanes and events')
    .option('--window <minutes>', 'Lane window in minutes, 1 to 1440', '30')
    .action(async (targetDir, options) => {
      const { runWatch } = await import('./commands/watch.js');
      await runWatch(targetDir, options);
    });

  program
    .command('validate [targetDir]')
    .description('Verify integrity of all .ai contracts, schemas, and agent profiles')
    .option('--strict', 'Also run the plan check on every open task and exit 1 on a finding')
    .action(async (targetDir, options) => {
      await runValidate(targetDir, options);
    });

  program
    .command('tasks [targetDir]')
    .description('List all project tasks with optional filters (--available, --status, --milestone, --json)')
    .option('-a, --available', 'Show only available unblocked tasks ready for execution')
    .option('-s, --status <status>', 'Filter tasks by status (pending, in_progress, completed, blocked)')
    .option('-m, --milestone <id>', 'Filter tasks by milestone ID or name')
    .option('--fast-path', 'Show only fast-path tasks')
    .option('--json', 'Output filtered tasks as JSON (a summary per task)')
    .option('--full', 'With --json, include every task field')
    .action(async (targetDir, options) => {
      await runTaskList(targetDir, { ...options, brief: !options.full });
    });

  program
    .command('verify [taskId] [targetDir]')
    .description('Execute task verification commands to prevent regressions and validate build health')
    .option('-a, --all', 'Run verification commands for all completed tasks in the project')
    .option('-m, --milestone <id>', 'Run verification commands for all tasks in a specific milestone')
    .option('--json', 'Output verification telemetry as JSON')
    .option('--timeout <ms>', 'Execution timeout in milliseconds per command (default 120000)', parseInt)
    .option('--isolation <mode>', 'Run checks in place (none) or in a clean copy (clean)')
    .option('--clean', 'Short for --isolation clean')
    .action(async (taskId, targetDir, options) => {
      await runVerify(taskId, targetDir, options);
    });

  program
    .command('bench [targetDir]')
    .description('Run synthetic evaluation benchmarks across concurrency, invariants, verifications, and telemetry')
    .option('-s, --scenario <scenario>', 'Target scenario to benchmark (concurrency, governor, verification, telemetry, e2e, all)', 'all')
    .option('-c, --concurrency <number>', 'Number of simulated concurrent agent workers', parseInt)
    .option('-o, --output <file>', 'Path to write the JSON benchmark report')
    .option('--json', 'Output raw benchmark metrics as JSON')
    .action(async (targetDir, options) => {
      await runBench(targetDir, options);
    });

  buildCli(program, PROFILE_RECORDS, REVIEW_GROUPS);

  buildCli(program, TASK_RECORDS, TASK_GROUPS);

  buildCli(program, MILESTONE_RECORDS, MILESTONE_GROUPS);

  buildCli(program, CHECK_RECORDS, REVIEW_GROUPS);

  buildCli(program, DESIGN_RECORDS, REVIEW_GROUPS);

  buildCli(program, FINDING_RECORDS, TASK_GROUPS);

  program
    .command('scorecard [targetDir]')
    .description('First try, scope, cost and quality per role and model')
    .option('--by <by>', 'role, model or both (default both)')
    .option('--milestone <id>', 'Only this milestone')
    .option('--since <date>', 'Only events from this day (YYYY-MM-DD)')
    .option('--task <id>', 'One task with every attempt')
    .option('--json', 'Output as JSON')
    .action((targetDir, options) => {
      runScorecard(targetDir, options);
    });

  program
    .command('stop [targetDir]')
    .description('Ask chat-run agents to stop writing (runner children ignore it)')
    .option('--task <id>', 'Only the lane holding this task')
    .option('--clear', 'Remove the stop flag')
    .action((targetDir, options) => {
      runStop(targetDir, options);
    });

  buildCli(program, QUEUE_RECORDS, RUN_GROUPS);

  buildCli(program, LEARN_RECORDS, PLAN_GROUPS);

  buildCli(program, PLAN_RECORDS, PLAN_GROUPS);

  buildCli(program, ESCALATION_RECORDS, TASK_GROUPS);

  buildCli(program, STYLE_RECORDS, PLAN_GROUPS);

  buildCli(program, REVIEW_RECORDS, REVIEW_GROUPS);

  buildCli(program, DIGEST_RECORDS, REVIEW_GROUPS);

  buildCli(program, RUNS_RECORDS, RUN_GROUPS);

  const hook = program
    .command('hook')
    .description('Claude Code hook entry points for role enforcement');

  const cliOption = '--cli <name>';
  const cliHelp = 'Calling CLI: claude, gemini, codex or antigravity (default: detect from the payload)';

  hook
    .command('check [targetDir]')
    .description('PreToolUse hook: read the tool call from stdin and warn or deny writes outside the active task scope')
    .option(cliOption, cliHelp)
    .action(async (targetDir, options) => {
      await runHookCheck(targetDir, { cli: options.cli });
    });

  hook
    .command('context [targetDir]')
    .description('SessionStart hook: print a short orientation for a new CLI session')
    .option(cliOption, cliHelp)
    .action(async (targetDir, options) => {
      const payload = await readHookPayload();
      runSessionContext(targetDir, undefined, { dialect: options.cli, payload });
    });

  hook
    .command('event [targetDir]')
    .description('Hook entry: record one activity event from the payload on stdin')
    .option(cliOption, cliHelp)
    .action(async (targetDir, options) => {
      const { runHookEvent } = await import('./commands/hook-event.js');
      await runHookEvent(targetDir, options.cli);
    });

  hook
    .command('inbox [targetDir]')
    .description('Hook entry: print pending owner messages in the calling CLI context format')
    .option(cliOption, cliHelp)
    .action(async (targetDir, options) => {
      const payload = await readHookPayload();
      const { runHookInbox } = await import('./commands/hook-inbox.js');
      runHookInbox(targetDir, { payload, cli: options.cli });
    });

  hook
    .command('status [targetDir]')
    .description('Show the enforcement mode, role and active task scope')
    .option('--json', 'Output status as JSON')
    .option(cliOption, cliHelp)
    .action((targetDir, options) => {
      runHookStatus(targetDir, { json: options.json });
    });

  buildCli(program, WORKTREE_RECORDS, TASK_GROUPS);

  buildCli(program, DB_RECORDS, RUN_GROUPS);

  program
    .command('studio [targetDir]')
    .description('Launch the local Nativ DB Studio web dashboard (alias for `db ui`)')
    .option('-p, --port <port>', 'Port to listen on (default 4983)')
    .option('--no-open', 'Do not open the browser automatically')
    .action(async (targetDir, options) => {
      await runDbUi(targetDir, options);
    });

  buildCli(program, TEST_RECORDS, REVIEW_GROUPS);

  buildCli(program, TRIAGE_RECORDS, REVIEW_GROUPS);

  buildCli(program, NOTIFY_RECORDS, REVIEW_GROUPS);

  buildCli(program, MCP_RECORDS, RUN_GROUPS);

  return program;
}

export async function run() {
  registerContractUndo();
  const program = createProgram();
  await program.parseAsync(process.argv);
}
