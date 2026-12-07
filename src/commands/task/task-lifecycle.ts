import path from 'node:path';
import pc from 'picocolors';
import { inboxAgentKey, takeInboxMessages } from '../../modules/governance/index.js';
import { parseIsolation, refuseHeadless } from '../../modules/gate/index.js';
import { resolveActiveProfileSettings } from '../../modules/settings/index.js';
import { loadPlan, resolveMainRoot, resolvePerson } from '../../modules/state/index.js';
import { addTaskUnlock, removeTaskUnlock } from '../../modules/guards/index.js';
import { queueOwnsLoop } from '../../runner/orchestrator.js';
import {
  blockTask, completeTask, startTask, editPlan, emitTaskEvent, recordOverride, startCheckout,
} from '../../modules/app/index.js';
import type { BlockResult, CompleteInfo, CompleteResult, IntegrityRefusal, VerifyFailure } from '../../modules/app/index.js';
import { getPlanPath, planCheckRefusal, TaskUnlockOptions, TaskCompleteOptions } from './task-common.js';

// Old import paths keep working; the helpers now live in the app module.
export { editPlan, emitTaskEvent, recordOverride, startCheckout };

export interface TaskStartOptions {
  /** Who claims the task; defaults to NATIV_AGENT_ID. */
  agent?: string;
  /** Human override: start a blocked task or one whose dependencies are unfinished. */
  force?: boolean;
  /** Person-only override: start even when the plan check rejects the task. */
  skipPlanCheck?: boolean;
}

function fail(message: string): void {
  console.error(pc.red(`\n✖ ${message}\n`));
  process.exitCode = 1;
}

export async function runTaskStart(taskId: string, targetDirArg?: string, options: TaskStartOptions = {}) {
  if (options.force && refuseHeadless('nativ task start --force')) return;
  if (options.skipPlanCheck && refuseHeadless('nativ task start --skip-plan-check')) return;
  const { targetDir } = getPlanPath(targetDirArg);
  const input = { taskId, root: targetDir, ...options };
  const out = await startTask(input, { planCheck: planCheckRefusal, queueOwnsLoop });
  if (!out.ok) return fail(out.reason);
  console.log(pc.green(`\n✔ Task [${pc.bold(taskId)}] marked as `) + pc.yellow('▶ in_progress') + '\n');
  printInbox(targetDir, out.agent);
}

/** Print owner messages not yet seen; each prints once. */
export function printInbox(root: string, agent?: string): void {
  const mainRoot = resolveMainRoot(root);
  for (const line of takeInboxMessages(mainRoot, inboxAgentKey(agent), 'task-cli')) {
    console.log(pc.cyan(line));
  }
}

export async function runTaskUnlock(taskId: string, targetDirArg?: string, options: TaskUnlockOptions = {}) {
  if (!options.revoke && refuseHeadless('nativ task unlock')) return;
  const { targetDir, planPath } = getPlanPath(targetDirArg);
  const plan = loadPlan(planPath);
  if (!plan) {
    process.exitCode = 1;
    return;
  }
  if (!plan.milestones.some((m) => m.tasks.some((t) => t.id === taskId))) {
    console.error(pc.red(`\n✖ Task [${taskId}] not found in .ai/master_plan.json\n`));
    process.exitCode = 1;
    return;
  }

  if (options.revoke) {
    const removed = removeTaskUnlock(targetDir, taskId);
    console.log(removed ? pc.green(`\n✔ Task [${taskId}] re-locked to its target files.\n`) : pc.dim(`\nTask [${taskId}] was not unlocked.\n`));
    return;
  }
  addTaskUnlock(targetDir, taskId, options.reason?.trim() || undefined, resolvePerson(targetDir));
  console.log(pc.yellow(`\n⚠ Task [${pc.bold(taskId)}] unlocked: its agent may edit files outside targetFiles.`));
  console.log(pc.dim('  .ai/ contracts and secret files stay protected. Re-lock with `nativ task unlock ' + taskId + ' --revoke`.\n'));
}

export async function runTaskComplete(
  taskId: string,
  targetDirArg?: string,
  options: TaskCompleteOptions & { isolation?: string } = {}
) {
  if (options.skipVerify && refuseHeadless('nativ task complete --no-verify')) return;
  let isolation: 'none' | 'clean' | undefined;
  try {
    isolation = parseIsolation(options);
  } catch (e) {
    return fail((e as Error).message);
  }
  const root = resolveMainRoot(path.resolve(targetDirArg || process.cwd()));
  const profile = resolveActiveProfileSettings(root);
  if (isolation === 'none' &&
    profile.verifyIsolationFailure === 'block' &&
    refuseHeadless('nativ task complete --isolation none')) return;
  const { targetDir } = getPlanPath(targetDirArg);
  const { notes, skipVerify, timeout } = options;
  const humanTerminal = Boolean(process.stdin.isTTY);
  const out = await completeTask({ taskId, root: targetDir, notes, skipVerify, timeout, isolation, humanTerminal });
  if (!out.ok) return showCompleteFailure(out);
  showInfo(out.info);
  if (out.info.lateNotFound) fail(out.info.lateNotFound);
  if (out.milestone) showMilestone(out.milestone);
  if (out.closed.length) console.log(pc.dim(`  Closed its open escalations: ${out.closed.join(', ')}`));
  console.log(pc.green(`\n✔ Task [${pc.bold(taskId)}] successfully marked as `) + pc.green('✔ completed') + '\n');
  printInbox(targetDir);
}

function showMilestone(m: { id: string; next?: { id: string; name: string } }): void {
  console.log(pc.green(`\n🏁 Milestone [${pc.bold(m.id)}] completed!`));
  if (m.next) console.log(pc.cyan(`▶ Active milestone advanced to: [${m.next.id}] ${m.next.name}`));
  else console.log(pc.bold(pc.green('🎉 All project milestones completed!')));
}

/** What ran before the outcome: the guard override and the verification line. */
function showInfo(info: CompleteInfo): void {
  const o = info.integrityOverride;
  if (o) {
    console.log(pc.yellow(`\n⚠ Test-integrity violations overridden via --no-verify for [${o.taskId}]:`));
    o.details.forEach((d) => console.log(pc.yellow(`    • ${d}`)));
  }
  const v = info.verification;
  if (!v) return;
  if (v.kind === 'bypassed') {
    console.log(pc.yellow(`\n⚠ Verification skipped via --no-verify for [${v.taskId}]`));
  } else if (v.kind === 'skipped') {
    if (v.warn) console.log(pc.yellow(`\n⚠ ${v.warn}`));
    console.log(pc.dim(`\n○ Verification skipped: no verification command specified for [${v.taskId}]`));
  } else {
    console.log(pc.green(`\n✔ Verification passed (${v.elapsed}s, isolation: ${v.isolation}): `) +
      pc.yellow(`\`${v.command}\``));
    for (const w of v.warnings) console.log(pc.yellow(`  ⚠ ${w}`));
  }
}

function showIntegrity(i: IntegrityRefusal): void {
  console.error(pc.red(`\n✖ Task [${pc.bold(i.taskId)}] cannot complete: ${i.message}`));
  i.findings.forEach((f) => console.error(pc.red(`    • [${f.rule}] ${f.detail}`)));
  console.error(pc.dim(`  Compared against ${i.comparedTo} (${i.baselineRef}).`));
  console.error(pc.yellow(`  Circuit Breaker: ${i.failures}/${i.maxThreshold} failures`));
  if (!i.tripped) {
    console.error(pc.white('  Restore the tests (or strengthen them) and retry. If removing them is intended, escalate:'));
    console.error(pc.white(`  nativ task escalate ${i.taskId} --type architectural_ambiguity --details "..."\n`));
    return;
  }
  console.error(pc.bold(pc.red('  🛑 CIRCUIT BREAKER TRIPPED: Task locked to blocked.')));
  console.error(pc.magenta(`  Escalation record written to .ai/escalation.json (${i.escalationId})`));
  if (i.proposal) console.error(pc.magenta(`  Self-healing proposal ${i.proposal.proposalId}: ${i.proposal.command}\n`));
}

function showVerifyFailure(reason: string, f: VerifyFailure): void {
  console.error(pc.red(`\n✖ ${reason}`));
  if (f.phase) console.error(pc.yellow(`  Phase:   ${f.phase}`));
  console.error(pc.yellow(`  Command: \`${f.command}\``));
  if (f.stderr) {
    console.error(pc.red('\n--- stderr ---'));
    console.error(pc.red(f.stderr));
  }
  if (f.stdout) {
    console.error(pc.dim('\n--- stdout ---'));
    console.error(pc.dim(f.stdout));
  }
  if (f.error) console.error(pc.red(`\nError: ${f.error}`));
  if (f.logFile) console.error(pc.dim(`\n  Full output: ${f.logFile}`));
  console.error(pc.yellow(`\n⚠ Task remains '${f.status}'. Fix the issue and retry:`));
  console.error(pc.white(`  nativ task complete ${f.taskId}`));
  console.error(pc.dim('  (or pass --no-verify to bypass verification check)\n'));
}

function showBlock(out: BlockResult): void {
  if (!out.ok) return fail(out.reason);
  console.log(pc.yellow(`\n⚠ Task [${pc.bold(out.taskId)}] marked as `) + pc.red('✖ blocked'));
  console.log(pc.dim(`  Reason: ${out.reason}\n`));
}

type Failed = Exclude<CompleteResult, { ok: true }>;

function showTimeout(out: Extract<Failed, { code: 'timeout' }>): void {
  console.error(pc.red(`\n✖ ${out.reason}`));
  console.error(pc.yellow('  Not counted as a failed attempt. Raise the limit with --timeout <ms>.\n'));
  if (!out.blocked) return;
  showBlock(out.blocked);
  console.error(pc.red(
    `The gate blocked ${out.taskId} after 2 timeouts in a row. A person raises the limit or fixes the hang.\n`,
  ));
}

function showFailedChecks(out: Extract<Failed, { code: 'verify_failed' }>): void {
  showVerifyFailure(out.reason, out.failure);
  if (!out.blocked) return;
  showBlock(out.blocked);
  console.error(pc.red(
    `The gate blocked ${out.failure.taskId} after 3 failed checks. Undo your edits to its target files ` +
      'and report; a person releases it.\n',
  ));
}

function showCompleteFailure(out: Failed): void {
  process.exitCode = 1;
  if (out.code === 'no_plan') {
    console.error(pc.red(`\n✖ No .ai/master_plan.json found at: ${out.path}`));
    console.log(pc.yellow('Run `nativ init` first to scaffold the workflow.\n'));
  } else if (out.code === 'integrity') {
    showIntegrity(out.integrity);
  } else if (out.code === 'aborted_early') {
    console.error(pc.red(`\n✖ ${out.reason}`));
    console.error(pc.yellow('  Not counted as a failed attempt. Run `nativ task complete` again.\n'));
  } else if (out.code === 'timeout') {
    showTimeout(out);
  } else if (out.code === 'verify_failed') {
    showFailedChecks(out);
  } else if (out.code === 'skip_blocked') {
    console.error(pc.red(`\n✖ ${out.reason}`));
    console.error(pc.yellow(`  Task remains '${out.status}'.\n`));
  } else if (out.code === 'changed') {
    showInfo(out.info);
    console.error(pc.red(`\n✖ ${out.reason}\n`));
  } else {
    console.error(pc.red(`\n✖ ${out.reason}\n`));
  }
}

export async function runTaskBlock(taskId: string, reason: string, targetDirArg?: string) {
  const { targetDir } = getPlanPath(targetDirArg);
  showBlock(await blockTask({ taskId, reason, root: targetDir }));
}
