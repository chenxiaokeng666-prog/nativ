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
import { runTestGen, TEST_GEN_FRAMEWORK_HELP } from './commands/test-gen.js';
import { runBench } from './commands/bench.js';
import { runTriage } from './commands/triage.js';
import { runNotifyTest } from './commands/notify.js';
import { runScorecard } from './commands/scorecard.js';
import { runStop } from './commands/stop.js';
import { runLearnPropose, runLearnDecide, runLearnList } from './commands/learn.js';
import { runPlanPropose, runPlanEdit, runPlanDecide, runPlanList } from './commands/plan.js';
import { runStyleScan, runStyleShow } from './commands/style.js';
import { runStyleDecide } from './commands/style-decide.js';
import { runReview, runDigestList, runDigestSeen, runDigestUndo } from './commands/review.js';
import { runProfileCommand } from './commands/profile.js';
import { runDesignCheck } from './commands/design-check.js';
import { runCheckDocs } from './commands/check.js';
import { MILESTONE_GROUPS, MILESTONE_RECORDS } from './commands/milestone.js';
import { runDbUi } from './commands/registry.js';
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

  program
    .command('profile [profile] [targetDir]')
    .description('Inspect or switch adaptive ceremony profiles (prototype, solo, enterprise)')
    .option('--json', 'Output profile configuration as JSON')
    .action(async (profile, targetDir, options) => {
      await runProfileCommand(profile, targetDir, options);
    });

  buildCli(program, TASK_RECORDS, TASK_GROUPS);

  buildCli(program, MILESTONE_RECORDS, MILESTONE_GROUPS);

  const check = program.command('check').description('Checks on project files');

  check
    .command('docs <files...>')
    .description('Check backticked paths, placeholders, settings and nativ flags in markdown files')
    .option('--json', 'Output findings as JSON')
    .action(async (files, options) => {
      await runCheckDocs(files, options);
    });

  const design = program.command('design').description('Design profile tools');

  design
    .command('check [paths...]')
    .description('Scan source files for design-rule violations (default path: src)')
    .option('--profile <id>', 'Design profile: nativ, taste-v1 or taste-v2')
    .option('--json', 'Output findings as JSON')
    .action((paths, options) => {
      runDesignCheck(paths, options);
    });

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

  const learn = program
    .command('learn')
    .description('Project lessons the contracts do not capture: agents propose, a human approves');

  learn
    .command('propose <insight> [targetDir]')
    .description('Propose a lesson for later workers (it waits for a human to approve it)')
    .option('--role <role>', 'Only workers with this role see it')
    .option('--files <globs>', 'Comma-separated files, dirs or globs; only tasks touching them see it')
    .option('--task <taskId>', 'The task where it came up')
    .option('-d, --details <details>', 'Longer explanation')
    .option('--by <who>', 'Who proposes it (defaults to NATIV_ROLE)')
    .option('--json', 'Output the stored learning as JSON')
    .action(async (insight, targetDir, options) => {
      await runLearnPropose(insight, targetDir, options);
    });

  learn
    .command('approve <id> [targetDir]')
    .description('Approve a proposed lesson so matching tasks carry it (interactive terminal only)')
    .option('-n, --note <note>', 'Why it was approved')
    .option('-y, --yes', 'Skip the confirmation question (still needs a terminal)')
    .action(async (id, targetDir, options) => {
      await runLearnDecide(id, 'approved', targetDir, options);
    });

  learn
    .command('reject <id> [targetDir]')
    .description('Reject a proposed or approved lesson (interactive terminal only)')
    .option('-n, --note <note>', 'Why it was rejected')
    .option('-y, --yes', 'Skip the confirmation question (still needs a terminal)')
    .action(async (id, targetDir, options) => {
      await runLearnDecide(id, 'rejected', targetDir, options);
    });

  learn
    .command('list [targetDir]')
    .description('List lessons')
    .option('-s, --status <status>', 'proposed, approved or rejected')
    .option('--role <role>', 'Only lessons scoped to this role')
    .option('--json', 'Output as JSON')
    .action(async (targetDir, options) => {
      await runLearnList(targetDir, options);
    });

  const plan = program
    .command('plan')
    .description('Changes to the plan: agents propose, a human approves');

  plan
    .command('propose <taskId> [targetDir]')
    .description('Propose a change to one task (it waits for a human to approve it)')
    .requiredOption('--reason <why>', 'Why the plan should change (at most 500 characters)')
    .option('--task <taskId>', 'The task where it came up')
    .option('--by <who>', 'Who proposes it (defaults to NATIV_AGENT_ID or NATIV_ROLE)')
    .option('--add-deps <ids>', 'Comma-separated dependencies to add')
    .option('--remove-deps <ids>', 'Comma-separated dependencies to remove')
    .option('--add-files <paths>', 'Comma-separated target files to add')
    .option('--retires-tests <paths>', 'Comma-separated tests/ files the task may delete ("" clears)')
    .option('--notes <text>', 'Replace the task notes')
    .option('--verify-timeout <ms>', 'Gate time limit in ms, 1000 to 3600000', parseInt)
    .option('--verify <command>', 'Replace the task verification command')
    .option('--release', 'Move a blocked task back to pending')
    .option('--drop', 'Drop the task (excludes every other change option)')
    .option('--replaced-by <taskId>', 'With --drop: the task that takes over its dependents')
    .option('--json', 'Output the stored record as JSON')
    .action(async (taskId, targetDir, options) => {
      await runPlanPropose(taskId, targetDir, options);
    });

  buildCli(program, ESCALATION_RECORDS, TASK_GROUPS);

  plan
    .command('edit <taskId> [targetDir]')
    .description('Architect edit of one task, applied now and recorded in the review digest')
    .option('--reason <why>', 'Why the plan changes (required)')
    .option('--add-deps <ids>', 'Comma-separated dependencies to add')
    .option('--remove-deps <ids>', 'Comma-separated dependencies to remove')
    .option('--set-deps <ids>', 'Replace the dependency list')
    .option('--add-files <paths>', 'Comma-separated target files to add')
    .option('--retires-tests <paths>', 'Comma-separated tests/ files the task may delete ("" clears)')
    .option('--notes <text>', 'Replace the task notes')
    .option('--verify-timeout <ms>', 'Gate time limit in ms, 1000 to 3600000', parseInt)
    .option('--verify <command>', 'Replace the task verification command')
    .option('--release', 'Move a blocked task back to pending')
    .option('--json', 'Output the stored record as JSON')
    .action(async (taskId, targetDir, options) => {
      await runPlanEdit(taskId, targetDir, options);
    });

  plan
    .command('approve <id> [targetDir]')
    .description('Approve a plan change and apply it (interactive terminal only)')
    .option('-n, --note <note>', 'Why it was approved')
    .option('-y, --yes', 'Skip the confirmation question (still needs a terminal)')
    .action(async (id, targetDir, options) => {
      await runPlanDecide(id, 'approved', targetDir, options);
    });

  plan
    .command('reject <id> [targetDir]')
    .description('Reject a plan change; the plan is not touched (interactive terminal only)')
    .option('-n, --note <note>', 'Why it was rejected')
    .option('-y, --yes', 'Skip the confirmation question (still needs a terminal)')
    .action(async (id, targetDir, options) => {
      await runPlanDecide(id, 'rejected', targetDir, options);
    });

  plan
    .command('list [targetDir]')
    .description('List plan changes; proposed ones show a fresh check')
    .option('-s, --status <status>', 'proposed, approved or rejected')
    .option('--task <taskId>', 'Only changes to this task')
    .option('--json', 'Output as JSON')
    .action(async (targetDir, options) => {
      await runPlanList(targetDir, options);
    });

  const style = program
    .command('style')
    .description('The learned code style of this project');

  style
    .command('scan [targetDir]')
    .description('Measure the repository and write .ai/code_style.json')
    .option('--dry-run', 'Print the result without writing')
    .option('--json', 'Output as JSON')
    .action(async (targetDir, options) => {
      await runStyleScan(targetDir, options);
    });

  style
    .command('show [targetDir]')
    .description('Print the project style rules')
    .option('--files <list>', 'Print the style summary for these comma-separated files')
    .option('--json', 'Output as JSON')
    .action(async (targetDir, options) => {
      await runStyleShow(targetDir, options);
    });

  style
    .command('decide <rule> [targetDir]')
    .description('Settle a style conflict: follow "nativ" or "codebase" (human only)')
    .requiredOption('--follow <choice>', 'nativ or codebase')
    .option('-y, --yes', 'Skip the confirmation question (still needs a terminal)')
    .action(async (rule, targetDir, options) => {
      await runStyleDecide(rule, options.follow, targetDir, options);
    });

  program
    .command('review [ids...]')
    .description('Run agent reviews of pending proposals (the reviewer decides, not the caller)')
    .option('--kind <kind>', 'lesson, plan_change, style or escalation')
    .option('--max <n>', 'Most proposals to review in one run')
    .option('--dry-run', 'Show what would be reviewed')
    .option('--json', 'Print outcomes as JSON')
    .option('--dir <dir>', 'Project directory')
    .action(async (ids, options) => {
      await runReview(ids, options.dir, options);
    });

  const digest = program
    .command('digest')
    .description('What agent reviews decided, with undo');

  digest
    .command('list', { isDefault: true })
    .description('List digest entries')
    .option('--unread', 'Only unread entries')
    .option('--kind <kind>', 'Only this kind')
    .option('--json', 'Print as JSON')
    .option('--dir <dir>', 'Project directory')
    .action((options) => runDigestList(options.dir, options));

  digest
    .command('seen [ids...]')
    .description('Mark entries as seen (human only)')
    .option('--all', 'Mark every entry')
    .option('--dir <dir>', 'Project directory')
    .action((ids, options) => runDigestSeen(ids, options.dir, options));

  digest
    .command('undo <id>')
    .description('Undo an agent decision (human only)')
    .option('--dir <dir>', 'Project directory')
    .action((id, options) => runDigestUndo(id, options.dir));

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

  const test = program
    .command('test')
    .description('Generate contract and database integrity tests from .ai/ contracts');

  test
    .command('gen [targetDir]')
    .description('Synthesize API contract and DB integrity test suites from .ai/api_contracts.json and .ai/db_schema.json')
    .option('-o, --output <dir>', 'Output directory, relative to the project (default tests/contract)')
    .option('-f, --framework <name>', `${TEST_GEN_FRAMEWORK_HELP} (default vitest)`)
    .option('-b, --base-url <url>', 'Base URL the API suites call (default http://localhost:3000)')
    .option('--dry-run', 'Show what would be generated without writing files')
    .option('--json', 'Output the generation result as JSON')
    .action(async (targetDir, options) => {
      await runTestGen(targetDir, options);
    });

  program
    .command('triage [escalationId] [targetDir]')
    .description('Run the Tier 1 AI Strategist (Claude by default, Gemini optional) on pending escalations: auto-resolve safe contract fixes or present a decision card')
    .option('-a, --all', 'Triage every pending escalation (report only, no prompts)')
    .option('--apply', 'Write sandbox-proven additive patches to the contracts and unblock their tasks')
    .option('--threshold <policy>', "Risk threshold: 'safe_contracts_only' (default) or 'all_non_destructive'")
    .option('--json', 'Output evaluations as JSON (no prompts)')
    .action(async (escalationId, targetDir, options) => {
      await runTriage(escalationId, targetDir, options);
    });

  program
    .command('notify')
    .description('Human notifications (webhook or command) for decisions and circuit-breaker trips')
    .command('test [targetDir]')
    .description('Send a sample notification through the configured webhook or command')
    .action(async (targetDir) => {
      await runNotifyTest(targetDir);
    });

  buildCli(program, MCP_RECORDS, RUN_GROUPS);

  return program;
}

export async function run() {
  registerContractUndo();
  const program = createProgram();
  await program.parseAsync(process.argv);
}
