// Project checks: quick commands from checks.project that run after the task's own check.
import path from 'node:path';
import { resolveMainRoot } from '../modules/state/index.js';
import type { MasterPlanTask } from '../modules/state/index.js';
import { loadSettings } from '../modules/settings/index.js';
import { runTaskVerification, digestFailure } from '../modules/gate/index.js';
import { recordGateResult } from '../modules/governance/index.js';
import { blockTask } from './task-block.js';
import type { CompleteInput, CompleteResult, VerifyFailure } from './task-shared.js';

type Outcome = { stop: CompleteResult } | { notes: string[] };

async function failure(
  task: MasterPlanTask, targetDir: string, command: string,
  result: Awaited<ReturnType<typeof runTaskVerification>>, priorFailures: number,
): Promise<CompleteResult> {
  const digest = digestFailure(targetDir, task.id, result);
  const detail: VerifyFailure = {
    taskId: task.id,
    exitCode: result.exitCode,
    command,
    stderr: digest.stderr,
    stdout: digest.stdout,
    error: result.error,
    logFile: digest.logFile ?? undefined,
    status: task.status,
  };
  // The own check's pass reset the counter, so replay the earlier failures plus this one.
  let attempt = recordGateResult(targetDir, task.id, false);
  for (let i = 0; i < priorFailures; i++) attempt = recordGateResult(targetDir, task.id, false);
  const blocked = attempt.exhausted
    ? await blockTask({ taskId: task.id, reason: 'Verification failed after 3 attempts (gate)', root: targetDir })
    : undefined;
  const reason = `Task [${task.id}] project check FAILED (exit code ${result.exitCode}): ${command}`;
  return { ok: false, code: 'verify_failed', reason, failure: detail, blocked };
}

/** Runs checks.project in order in the work dir; stops at the first failure. */
export async function runProjectChecks(
  input: CompleteInput, task: MasterPlanTask, targetDir: string, workDir: string,
  priorFailures: number,
): Promise<Outcome> {
  const commands = loadSettings(resolveMainRoot(path.resolve(input.root))).checks.project;
  const notes: string[] = [];
  for (const command of commands) {
    const own = { ...task, verificationCommand: command, verifyTimeoutMs: undefined, targetFiles: [] };
    const opts = { cwd: workDir, timeout: input.timeout, isolation: input.isolation };
    const result = await runTaskVerification(own, opts);
    if (!result.success) return { stop: await failure(task, targetDir, command, result, priorFailures) };
    notes.push(`Project check passed: ${command}`);
  }
  return { notes };
}
