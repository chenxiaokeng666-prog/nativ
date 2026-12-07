// Task use cases: add, start, complete, block. They return data and never print or exit.
// The plan check and the queue check are optional parts, so callers inject them.
import fs from 'node:fs';
import path from 'node:path';
import {
  loadPlan, resolveMainRoot, resolveGitHead, resolvePerson, withPlanLock, isDocPath,
  isSubagentType, SUBAGENT_TYPES, FIX_REASONS, validateMasterPlanTask,
} from '../modules/state/index.js';
import type {
  MasterPlan, MasterPlanMilestone, MasterPlanTask, TaskOverride, TaskOverrideAction, TaskFix, FixReason,
  TaskComplexity, VerificationKind, SubagentType,
} from '../modules/state/index.js';
import { configuredInvocation, cliString, resolveCliInvocation } from '../modules/setup/index.js';
import { resolveActiveProfileSettings } from '../modules/settings/index.js';
import {
  claimConflict, droppedRefusal, resolveAgentId, startRefusal, isSettled, settleMilestone,
  findArchivedMilestoneId, archivedTaskMessage, planStore,
} from '../modules/plan/index.js';
import {
  CircuitBreaker, TestIntegrityGuard, withArchivedAsDone, archivedTaskIds, runTaskVerification, evaluateSkip, digestFailure,
  resolveVerifyTimeout, formatDuration, isTimeout,
} from '../modules/gate/index.js';
import type { VerificationResult } from '../modules/gate/index.js';
import {
  closeEscalationsForTask, recordGateResult, checkPlanChange, isRefusal, proposePlanChange,
} from '../modules/governance/index.js';
import {
  appendEvent, attemptFacts, cleanText, cleanPath, recordTaskStart, recordTaskComplete,
} from '../modules/insights/index.js';
import type { VerifyData } from '../modules/insights/index.js';

/** Injected optional parts: a plan check (contracts) and a queue check (execution). */
export type PlanCheck = (plan: MasterPlan, task: MasterPlanTask, root: string) => string | null;
export type QueueOwnsLoop = (root: string) => boolean;

export const QUEUE_REFUSAL =
  'The queue runner is working through the plan. Stop it with nativ queue stop, or watch it in the Studio.';

export interface Refused { ok: false; code: string; reason: string }
const refused = (code: string, reason: string): Refused => ({ ok: false, code, reason });

function findTask(plan: MasterPlan, taskId: string) {
  for (const milestone of plan.milestones) {
    const task = milestone.tasks.find((t) => t.id === taskId);
    if (task) return { task, milestone };
  }
  return null;
}

/** Edits the plan through the plan store; ctx.abort() leaves it unwritten. */
export function editPlan(root: string, fn: (plan: MasterPlan, ctx: { abort(): void }) => void) {
  return planStore.edit(root, (plan) => {
    let aborted = false;
    fn(plan, { abort: () => { aborted = true; } });
    return aborted ? 'aborted' : null;
  });
}

/** The task's worktree when it has one, so its start commit is that branch's HEAD. */
export function startCheckout(targetDir: string, taskId: string): string {
  const worktree = path.join(targetDir, '.worktrees', `task-${taskId}`);
  return fs.existsSync(worktree) ? worktree : targetDir;
}

/** Appends a task lifecycle event; never throws, so it cannot change the command's result. */
export function emitTaskEvent(
  root: string,
  taskId: string,
  action: 'start' | 'complete' | 'block' | 'reclaim' | 'escalate',
  agent?: string,
): void {
  try {
    const by = cleanText(agent ?? resolveAgentId());
    appendEvent(root, {
      v: 1,
      at: new Date().toISOString(),
      src: 'cli',
      lane: { id: `cli:${by ?? 'terminal'}` },
      task: { id: taskId, via: 'command' },
      kind: 'task',
      data: { action, ...(by ? { by } : {}) },
    });
  } catch {
    // Activity logging is best effort.
  }
}

/** Appends a record of a human override to the task; call it inside the plan lock. */
export function recordOverride(task: MasterPlanTask, action: TaskOverrideAction, root: string): void {
  const by = resolvePerson(root);
  const entry: TaskOverride = { action, at: new Date().toISOString(), ...(by ? { by } : {}) };
  task.overrides = [...(task.overrides ?? []), entry];
}

// ── block ───────────────────────────────────────────────────────────────────

export type BlockResult = { ok: true; taskId: string; reason: string } | Refused;

export async function blockTask(input: { taskId: string; reason: string; root: string }): Promise<BlockResult> {
  const { taskId, root } = input;
  if (!input.reason || input.reason.trim().length === 0) {
    return refused('no_reason', 'A reason must be provided via `--reason <text>` when blocking a task.');
  }
  let result = null as BlockResult | null;
  await editPlan(root, (plan, ctx) => {
    const hit = findTask(plan, taskId);
    if (!hit) {
      ctx.abort();
      result = refused('not_found', `Task [${taskId}] not found in .ai/master_plan.json`);
      return;
    }
    const why = droppedRefusal(hit.task) ?? claimConflict(hit.task, resolveAgentId());
    if (why) {
      ctx.abort();
      result = refused('refused', why);
      return;
    }
    hit.task.status = 'blocked';
    hit.task.notes = input.reason.trim();
    delete hit.task.claimedBy;
    delete hit.task.claimedAt;
    result = { ok: true, taskId, reason: hit.task.notes };
  });
  if (result?.ok) emitTaskEvent(root, taskId, 'block');
  return result ?? refused('no_plan', 'The plan could not be edited.');
}

// ── start ───────────────────────────────────────────────────────────────────

export interface StartInput { taskId: string; root: string; agent?: string; force?: boolean; skipPlanCheck?: boolean }
export type StartResult = { ok: true; taskId: string; agent?: string } | Refused;

export async function startTask(
  input: StartInput,
  deps: { planCheck: PlanCheck; queueOwnsLoop: QueueOwnsLoop },
): Promise<StartResult> {
  const { taskId, root: targetDir } = input;
  if (!input.force && !process.env.NATIV_RUN_ID && deps.queueOwnsLoop(resolveMainRoot(targetDir))) {
    return refused('queue', QUEUE_REFUSAL);
  }
  const agent = resolveAgentId(input.agent);
  let started: MasterPlanTask | null = null;
  let result = null as StartResult | null;

  await editPlan(targetDir, (plan, ctx) => {
    const hit = findTask(plan, taskId);
    if (!hit) {
      ctx.abort();
      const archivedIn = findArchivedMilestoneId(plan, taskId);
      const why = archivedIn
        ? archivedTaskMessage(taskId, archivedIn)
        : `Task [${taskId}] not found in .ai/master_plan.json`;
      result = refused('not_found', why);
      return;
    }
    const { task, milestone } = hit;
    const dropped = droppedRefusal(task);
    if (dropped) {
      ctx.abort();
      result = refused('dropped', dropped);
      return;
    }
    const wouldRefuse = startRefusal(withArchivedAsDone(plan), task, agent);
    if (input.force && wouldRefuse) recordOverride(task, 'start --force', targetDir);
    if (wouldRefuse && !input.force) {
      ctx.abort();
      result = refused('claim', wouldRefuse);
      return;
    }
    const planRefusal = input.skipPlanCheck ? null : deps.planCheck(plan, task, targetDir);
    if (planRefusal) {
      ctx.abort();
      result = refused('plan_check', planRefusal);
      return;
    }
    const resumed = task.status === 'in_progress';
    task.status = 'in_progress';
    task.claimedAt = new Date().toISOString();
    if (agent) task.claimedBy = agent;
    else if (!resumed) delete task.claimedBy;
    if (milestone.status === 'pending') milestone.status = 'in_progress';
    if (plan.overallStatus === 'pending') plan.overallStatus = 'in_progress';
    plan.activeMilestoneId = milestone.id;

    // Pin the commit this task starts from so completion can prove the test
    // suites that existed here were not deleted or weakened.
    const baseline = resolveGitHead(startCheckout(targetDir, taskId));
    if (baseline) CircuitBreaker.recordBaseline(targetDir, taskId, baseline);
    started = task;
  });
  if (!started) return result ?? refused('no_plan', 'The plan could not be edited.');
  try {
    await recordTaskStart(targetDir, started);
  } catch {
    // Non-fatal
  }
  emitTaskEvent(targetDir, taskId, 'start', agent);
  return { ok: true, taskId, agent };
}

// ── complete ────────────────────────────────────────────────────────────────

export interface CompleteInput {
  taskId: string;
  root: string;
  notes?: string;
  skipVerify?: boolean;
  timeout?: number;
  isolation?: 'none' | 'clean';
  /** True when a person at a terminal runs it, so --no-verify may override the integrity guard. */
  humanTerminal?: boolean;
}

export type VerificationNote =
  | { kind: 'passed'; elapsed: string; isolation: string; command: string; warnings: string[] }
  | { kind: 'skipped'; warn?: string; taskId: string }
  | { kind: 'bypassed'; taskId: string };

/** What the caller shows before the final outcome, in this order. */
export interface CompleteInfo {
  integrityOverride?: { taskId: string; details: string[] };
  verification?: VerificationNote;
  lateNotFound?: string;
}

export interface IntegrityRefusal {
  taskId: string;
  message: string;
  findings: { rule: string; detail: string }[];
  comparedTo: string;
  baselineRef?: string;
  failures: number;
  maxThreshold: number;
  tripped: boolean;
  escalationId?: string;
  proposal?: { proposalId: string; command: string };
}

export type CompleteResult =
  | { ok: true; task: MasterPlanTask; info: CompleteInfo; milestone?: { id: string; next?: { id: string; name: string } }; closed: string[] }
  | { ok: false; code: 'no_plan'; reason: string; path: string }
  | { ok: false; code: 'integrity'; reason: string; integrity: IntegrityRefusal }
  | { ok: false; code: 'aborted_early'; reason: string; exitCode?: number }
  | { ok: false; code: 'timeout'; taskId: string; reason: string; took: string; source: string; blocked?: BlockResult }
  | { ok: false; code: 'verify_failed'; reason: string; failure: VerifyFailure; blocked?: BlockResult }
  | { ok: false; code: 'skip_blocked'; reason: string; status: string }
  | { ok: false; code: 'changed'; reason: string; info: CompleteInfo }
  | (Refused & { code: 'not_found' | 'dropped' | 'blocked' | 'claim' | 'unreadable' });

export interface VerifyFailure {
  taskId: string;
  exitCode?: number;
  phase?: string;
  command: string;
  stderr?: string;
  stdout?: string;
  error?: string;
  logFile?: string;
  status: string;
}

/** A check killed by a signal within seconds ran no test, so it is not the code's fault. */
function isEarlyAbort(r: VerificationResult): boolean {
  if (r.success || r.skipped || isTimeout(r.error)) return false;
  return (r.exitCode ?? 0) >= 128 && r.durationMs < 10_000;
}

function laneEvent(root: string, taskId: string, kind: 'verify' | 'violation', data: unknown): void {
  const by = cleanText(resolveAgentId());
  appendEvent(root, {
    v: 1,
    at: new Date().toISOString(),
    src: 'cli',
    lane: { id: `cli:${by ?? 'terminal'}` },
    task: { id: taskId, via: 'command' },
    kind,
    data,
  } as never);
}

/** Counts only: no output, digest text or messages reach the log. */
async function emitVerifyEvent(root: string, taskId: string, r: VerificationResult): Promise<void> {
  try {
    const facts = r.skipped ? null : await attemptFacts(root, taskId);
    const failed = r.phases?.find((p) => !p.success);
    const issues = r.codeShape?.issues ?? [];
    const byKind: Record<string, number> = {};
    for (const i of issues) byKind[i.kind] = (byKind[i.kind] ?? 0) + 1;
    const data: Omit<VerifyData, 'cause'> & { cause?: 'timeout' | 'spawn' } = {
      pass: r.success, durationMs: r.durationMs, exitCode: r.exitCode,
    };
    if (!r.success && r.cause) data.cause = r.cause;
    if (facts) Object.assign(data, facts);
    const phase = cleanText(failed?.name);
    if (phase) data.failedPhase = phase;
    if (r.skipped) data.skipped = true;
    if (issues.length) data.shape = { issues: issues.length, byKind };
    laneEvent(root, taskId, 'verify', data);
  } catch {
    // Activity logging is best effort.
  }
}

/** One violation event per file the integrity guard refused; paths only, no content. */
function emitIntegrityViolations(root: string, taskId: string, paths: string[]): void {
  try {
    for (const p of paths) {
      const data = { rule: 'test_integrity', mode: 'block', tool: 'task complete', path: cleanPath(p) ?? '' };
      laneEvent(root, taskId, 'violation', data);
    }
  } catch {
    // Activity logging is best effort.
  }
}

/** Why completion must not write: the task changed under us while verification ran. */
function changedDuringVerification(
  task: MasterPlanTask,
  seen: { status: string; claimedBy?: string },
  agent: string | undefined,
): string | null {
  if (task.status === 'completed') return `Task [${task.id}] is already completed; nothing to change.`;
  if (task.status === 'blocked' && seen.status !== 'blocked') {
    return `Task [${task.id}] was blocked while verification ran${task.notes ? ` (${task.notes})` : ''}.`;
  }
  const now = task.claimedBy;
  if (now && now !== seen.claimedBy && now !== agent) {
    return `Task [${task.id}] is already claimed by ${now} since ${task.claimedAt}. ` +
      'Pick another task with `nativ task next`.';
  }
  return null;
}

/** The plan, or why it cannot be read; the plan loader's own printing is switched off. */
function readPlanFile(planPath: string): { plan: MasterPlan } | { code: 'no_plan' | 'unreadable'; reason: string } {
  const plan = loadPlan(planPath, { silent: true });
  if (plan) return { plan };
  if (!fs.existsSync(planPath)) return { code: 'no_plan', reason: `No .ai/master_plan.json found at: ${planPath}` };
  try {
    JSON.parse(fs.readFileSync(planPath, 'utf8'));
    return { code: 'unreadable', reason: 'Failed to parse .ai/master_plan.json' };
  } catch (err) {
    return { code: 'unreadable', reason: `Failed to parse .ai/master_plan.json: ${(err as Error).message}` };
  }
}

function checkIntegrity(input: CompleteInput, taskId: string, targetDir: string): CompleteResult | CompleteInfo | null {
  const integrity = TestIntegrityGuard.evaluate(targetDir, taskId);
  if (integrity.approved) return null;
  if (input.skipVerify && input.humanTerminal) {
    return { integrityOverride: { taskId, details: integrity.findings.map((f) => f.detail) } };
  }
  const affected = [...new Set(integrity.findings.map((f) => f.path))];
  emitIntegrityViolations(targetDir, taskId, affected);
  const { state, escalationId, proposal } = CircuitBreaker.recordGuardViolation(
    targetDir,
    taskId,
    integrity,
    { escalationType: 'architectural_ambiguity', affected, intent: `Complete task ${taskId} with modified test suites` },
    () => TestIntegrityGuard.proposeRestoration(targetDir, integrity),
  );
  const restore = proposal?.kind === 'restore_tests'
    ? { proposalId: proposal.proposalId, command: proposal.commands[0] }
    : undefined;
  return {
    ok: false,
    code: 'integrity',
    reason: integrity.message,
    integrity: {
      taskId,
      message: integrity.message,
      findings: integrity.findings.map((f) => ({ rule: f.rule, detail: f.detail })),
      comparedTo: integrity.baselineRecorded ? 'the commit recorded at task start' : 'HEAD',
      baselineRef: integrity.baselineRef?.slice(0, 12),
      failures: state.consecutiveFailures,
      maxThreshold: state.maxThreshold,
      tripped: state.tripped,
      escalationId,
      proposal: restore,
    },
  };
}

type Gate = { stop: CompleteResult } | { vResult: VerificationResult; note?: VerificationNote };

async function runGate(input: CompleteInput, task: MasterPlanTask, targetDir: string): Promise<Gate> {
  const taskId = task.id;
  if (input.skipVerify) {
    const vResult: VerificationResult = {
      command: task.verificationCommand || 'none', durationMs: 0, exitCode: 0,
      stdout: '', stderr: '', skipped: true, success: true,
    };
    return { vResult, note: { kind: 'bypassed', taskId } };
  }
  const profile = resolveActiveProfileSettings(resolveMainRoot(path.resolve(input.root)));
  const limit = resolveVerifyTimeout(targetDir, task, input.timeout);
  const vResult = await runTaskVerification(task, { cwd: targetDir, timeout: limit.ms, isolation: input.isolation });
  const timedOut = !vResult.success && isTimeout(vResult.error);
  await emitVerifyEvent(targetDir, taskId, vResult);
  if (isEarlyAbort(vResult)) {
    const reason = `Verification aborted early (exit code ${vResult.exitCode}) before any test ran.`;
    return { stop: { ok: false, code: 'aborted_early', reason, exitCode: vResult.exitCode } };
  }
  const attempt = vResult.skipped ? null : recordGateResult(targetDir, taskId, vResult.success, timedOut);
  if (timedOut) {
    const took = formatDuration(vResult.durationMs);
    const blocked = attempt?.exhausted
      ? await blockTask({ taskId, reason: 'Verification timed out twice (gate)', root: targetDir })
      : undefined;
    const reason = `Verification timed out after ${took} (limit from ${limit.source})`;
    return { stop: { ok: false, code: 'timeout', taskId, reason, took, source: limit.source, blocked } };
  }
  if (!vResult.success) return { stop: await verifyFailed(task, vResult, targetDir, attempt?.exhausted) };
  if (vResult.skipped) {
    const skip = evaluateSkip(task, profile.skippedCheck);
    if (skip.action === 'block') {
      const reason = `Task [${taskId}] cannot complete: ${skip.message}`;
      return { stop: { ok: false, code: 'skip_blocked', reason, status: task.status } };
    }
    const warn = skip.action === 'warn' ? skip.message : undefined;
    return { vResult, note: { kind: 'skipped', warn, taskId } };
  }
  const elapsed = (vResult.durationMs / 1000).toFixed(2);
  const note: VerificationNote = {
    kind: 'passed', elapsed, isolation: vResult.isolation ?? 'none',
    command: task.verificationCommand, warnings: vResult.warnings ?? [],
  };
  return { vResult, note };
}

async function verifyFailed(
  task: MasterPlanTask, vResult: VerificationResult, targetDir: string, exhausted?: boolean,
): Promise<CompleteResult> {
  const taskId = task.id;
  const digest = digestFailure(targetDir, taskId, vResult);
  const showError = vResult.error && !vResult.stderr?.includes(vResult.error);
  const failure: VerifyFailure = {
    taskId,
    exitCode: vResult.exitCode,
    phase: vResult.phases?.find((p) => !p.success)?.name,
    command: vResult.command,
    stderr: digest.stderr,
    stdout: digest.stdout,
    error: showError ? vResult.error : undefined,
    logFile: digest.logFile ?? undefined,
    status: task.status,
  };
  const blocked = exhausted
    ? await blockTask({ taskId, reason: 'Verification failed after 3 attempts (gate)', root: targetDir })
    : undefined;
  const reason = `Task [${taskId}] verification FAILED with exit code ${vResult.exitCode}:`;
  return { ok: false, code: 'verify_failed', reason, failure, blocked };
}

/** Marks the task completed under the plan lock; a refusal here means it changed during the check. */
async function writeCompletion(
  input: CompleteInput, info: CompleteInfo, seen: { status: string; claimedBy?: string }, agent?: string,
) {
  const { taskId, root: targetDir } = input;
  let outcome: CompleteResult | null = null;
  let written = false;
  let milestone: { id: string; next?: { id: string; name: string } } | undefined;
  await editPlan(targetDir, (plan, ctx) => {
    const hit = findTask(plan, taskId);
    if (!hit) {
      ctx.abort();
      info.lateNotFound = `Task [${taskId}] not found in .ai/master_plan.json`;
      return;
    }
    const why = droppedRefusal(hit.task) ?? changedDuringVerification(hit.task, seen, agent);
    if (why) {
      ctx.abort();
      outcome = { ok: false, code: 'changed', reason: why, info };
      return;
    }
    if (input.skipVerify) recordOverride(hit.task, 'complete --no-verify', targetDir);
    hit.task.status = 'completed';
    delete hit.task.claimedBy;
    delete hit.task.claimedAt;
    if (input.notes) hit.task.notes = input.notes;
    written = true;
    // Completed and dropped tasks both settle a milestone
    if (hit.milestone.tasks.every(isSettled)) {
      const { next } = settleMilestone(plan, hit.milestone);
      milestone = { id: hit.milestone.id, next: next ? { id: next.id, name: next.name } : undefined };
    }
  });
  return { outcome, written, milestone };
}

export async function completeTask(input: CompleteInput): Promise<CompleteResult> {
  const { taskId } = input;
  const targetDir = path.resolve(input.root);
  const planPath = planStore.planStorePath(targetDir);
  const read = readPlanFile(planPath);
  if (!('plan' in read)) return { ok: false, code: read.code, reason: read.reason, path: planPath } as CompleteResult;
  const hit = findTask(read.plan, taskId);
  if (!hit) return refused('not_found', `Task [${taskId}] not found in .ai/master_plan.json`) as CompleteResult;
  const task = hit.task;
  const agent = resolveAgentId();
  const early = droppedRefusal(task) ?? blockedRefusal(task) ?? claimConflict(task, agent);
  if (early) return { ok: false, code: task.status === 'blocked' ? 'blocked' : 'claim', reason: early };
  const seen = { status: task.status, claimedBy: task.claimedBy };

  const info: CompleteInfo = {};
  const guard = checkIntegrity(input, taskId, targetDir);
  if (guard && 'ok' in guard) return guard;
  if (guard) Object.assign(info, guard);

  const gate = await runGate(input, task, targetDir);
  if ('stop' in gate) return gate.stop;
  info.verification = gate.note;

  const done = await writeCompletion({ ...input, root: targetDir }, info, seen, agent);
  if (done.outcome) return done.outcome;
  if (done.written) emitTaskEvent(targetDir, taskId, 'complete', agent);
  CircuitBreaker.recordSuccess(targetDir, taskId);
  CircuitBreaker.clearBaseline(targetDir, taskId);
  const closed = closeEscalationsForTask(targetDir, taskId, 'Closed automatically: the task was completed.');
  try {
    await recordTaskComplete(targetDir, task, gate.vResult, input.notes);
  } catch {
    // Non-fatal telemetry recording
  }
  return { ok: true, task, info, milestone: done.milestone, closed };
}

function blockedRefusal(task: MasterPlanTask): string | null {
  if (task.status !== 'blocked') return null;
  return `Task [${task.id}] is blocked and cannot complete. A person releases it with ` +
    `nativ task start ${task.id} --force in a terminal.`;
}

// ── add ─────────────────────────────────────────────────────────────────────

export interface AddTaskOptions {
  milestone?: string;
  agent?: string;
  verify?: string;
  files?: string | string[];
  description?: string;
  fastPath?: boolean;
  deps?: string | string[];
  notes?: string;
  specRefs?: string | string[];
  complexity?: string;
  kind?: string;
  accept?: string | string[];
  newMilestone?: string;
  force?: boolean;
  skipPlanCheck?: boolean;
  verifyTimeout?: number;
  fixes?: string | string[];
  retiresTests?: string | string[];
}

export interface TaskAddResult {
  task: MasterPlanTask;
  milestoneId: string;
  milestoneName: string;
  createdMilestone: boolean;
  reopenedMilestone: boolean;
}

/** What happened to the retired-tests list; the list itself only enters the plan by review. */
export interface RetiresOutcome {
  paths: string[];
  proposalId?: string;
  refusal?: string;
  note: string;
}

export interface AddFailure { ok: false; code: string; message: string }
export type AddResult =
  | { ok: true; result: TaskAddResult; fastPath: boolean; retires?: RetiresOutcome }
  | AddFailure;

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

const failAdd = (code: string, message: string): AddFailure => ({ ok: false, code, message });

/** Default check for a docs task: `nativ check docs` on its markdown files, or '' without any. */
function defaultDocsCheck(targetFiles: string[]): string {
  const docs = targetFiles.filter((f) => /\.md$/i.test(f));
  if (!docs.length) return '';
  const cli = cliString(configuredInvocation(process.cwd()) ?? resolveCliInvocation({}));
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

type Picked = { milestone: MasterPlanMilestone; created: boolean } | AddFailure;

/** Routes the task: --new-milestone, --milestone, the fast-path milestone, else the active one. */
function pickMilestone(plan: MasterPlan, o: AddTaskOptions): Picked {
  const fastPath = o.fastPath === true;
  const newName = o.newMilestone?.trim();
  if (o.newMilestone !== undefined && !newName) return failAdd('INVALID_MILESTONE_NAME', 'A new milestone needs a name');
  if (newName && (o.milestone || fastPath)) {
    return failAdd('CONFLICTING_OPTIONS', '--new-milestone cannot be used with --milestone or --fast-path');
  }
  const stillOpen = plan.milestones.filter((m) => !m.fastPath && m.status !== 'completed');
  if (newName && stillOpen.length && !o.force) {
    const ids = stillOpen.map((m) => m.id).join(', ');
    return failAdd('MILESTONE_STILL_OPEN', `Milestone ${ids} is not completed yet. Finish it first, or pass --force`);
  }
  if (newName) {
    const milestone: MasterPlanMilestone = {
      id: generateNextMilestoneId(plan), name: newName, status: 'in_progress', tasks: [],
    };
    plan.milestones.push(milestone);
    // An open active milestone keeps focus; the new one only takes over when none is open.
    const active = plan.milestones.find((m) => m.id === plan.activeMilestoneId);
    const activeOpen = !!active && active.status !== 'completed' && !active.archived;
    if (!activeOpen) {
      plan.activeMilestoneId = milestone.id;
      plan.overallStatus = 'in_progress';
    }
    return { milestone, created: true };
  }
  if (o.milestone) {
    const found = findMilestone(plan, o.milestone);
    if (Array.isArray(found)) {
      const ids = found.map((m) => m.id).join(', ');
      return failAdd('AMBIGUOUS_MILESTONE', `"${o.milestone}" matches several milestones: ${ids}`);
    }
    if (!found) return failAdd('UNKNOWN_MILESTONE', `Milestone "${o.milestone}" not found`);
    return { milestone: found, created: false };
  }
  if (fastPath) {
    const existing = plan.milestones.find((m) => m.fastPath === true && !m.archived);
    if (existing) return { milestone: existing, created: false };
    const milestone: MasterPlanMilestone = {
      id: generateNextMilestoneId(plan), name: FAST_PATH_MILESTONE_NAME, status: 'pending', fastPath: true, tasks: [],
    };
    plan.milestones.push(milestone);
    return { milestone, created: true };
  }
  const active = plan.milestones.find((m) => m.id === plan.activeMilestoneId);
  const milestone = active && active.status !== 'completed' ? active : plan.milestones.find((m) => m.status !== 'completed');
  if (!milestone) {
    return failAdd('NO_OPEN_MILESTONE', 'Every milestone is completed. Pass --milestone <id> to reopen one, or --fast-path');
  }
  return { milestone, created: false };
}

type Checked = { deps: string[]; fixes: TaskFix[]; timeout?: number } | AddFailure;

/** Validates timeout, dependencies and fixes against the plan's task ids. */
function checkLinks(plan: MasterPlan, o: AddTaskOptions): Checked {
  const existingIds = new Set([...plan.milestones.flatMap((m) => m.tasks.map((t) => t.id)), ...archivedTaskIds(plan)]);
  const timeout = o.verifyTimeout;
  if (timeout !== undefined && !isVerifyTimeout(timeout)) {
    return failAdd('INVALID_VERIFY_TIMEOUT', 'The verify timeout must be a whole number of ms from 1000 to 3600000.');
  }
  const deps = [...new Set(splitList(o.deps))];
  const unknownDeps = deps.filter((d) => !existingIds.has(d));
  if (unknownDeps.length) return failAdd('UNKNOWN_DEPENDENCY', `Unknown dependency task ID(s): ${unknownDeps.join(', ')}`);
  const parsed = parseFixes(splitList(o.fixes));
  if (parsed.bad) return failAdd('INVALID_FIXES', `Bad --fixes "${parsed.bad}". Use <taskId>:<${FIX_REASONS.join('|')}>`);
  const unknownFixes = parsed.fixes.filter((f) => !existingIds.has(f.taskId));
  if (unknownFixes.length) {
    return failAdd('UNKNOWN_FIXES_TASK', `Unknown fixes task ID(s): ${unknownFixes.map((f) => f.taskId).join(', ')}`);
  }
  const live = plan.milestones.flatMap((m) => m.tasks);
  const droppedIds = new Set(live.filter((t) => t.status === 'dropped').map((t) => t.id));
  for (const m of plan.milestones) for (const id of m.archived?.droppedTaskIds ?? []) droppedIds.add(id);
  const droppedDeps = deps.filter((d) => droppedIds.has(d));
  if (droppedDeps.length) return failAdd('DROPPED_DEPENDENCY', `Dependency on dropped task(s): ${droppedDeps.join(', ')}`);
  return { deps, fixes: parsed.fixes, timeout };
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

/**
 * Appends a task to the plan with an auto-incremented ID.
 * Routing: --milestone wins; otherwise fast-path tasks go to the fast-path milestone (created on
 * first use) and planned tasks to the active milestone. Completed milestones are reopened.
 */
export async function addTask(
  input: { title: string; root: string; options?: AddTaskOptions },
  deps: { planCheck: PlanCheck },
): Promise<AddResult> {
  const options = input.options ?? {};
  const targetDir = path.resolve(input.root);
  const planPath = planStore.planStorePath(targetDir);
  const added = await withPlanLock(planPath, (plan, ctx): AddFailure | { result: TaskAddResult; retiresTests: string[] } => {
    const abort = (f: AddFailure) => { ctx.abort(); return f; };
    if (!Array.isArray(plan.milestones)) {
      return abort(failAdd('INVALID_PLAN', '.ai/master_plan.json is missing its "milestones" array'));
    }
    const cleanTitle = (input.title ?? '').trim();
    if (!cleanTitle) return abort(failAdd('INVALID_TITLE', 'A task title is required'));
    const agent = (options.agent ?? 'backend').trim();
    if (!isSubagentType(agent)) {
      return abort(failAdd('INVALID_AGENT', `Unknown sub-agent "${agent}". Expected one of: ${SUBAGENT_TYPES.join(', ')}`));
    }
    const links = checkLinks(plan, options);
    if ('ok' in links) return abort(links);
    const picked = pickMilestone(plan, options);
    if ('ok' in picked) return abort(picked);
    const { milestone } = picked;
    if (milestone.archived) {
      const how = `Restore it first with: nativ milestone restore ${milestone.id}`;
      return abort(failAdd('MILESTONE_ARCHIVED', `Milestone ${milestone.id} is archived. ${how}`));
    }
    const built = buildTask(plan, options, agent, cleanTitle, links);
    if ('ok' in built) return abort(built);
    const { task, retiresTests } = built;
    milestone.tasks.push(task);
    const planRefusal = options.skipPlanCheck ? null : deps.planCheck(plan, task, targetDir);
    if (planRefusal) return abort(failAdd('PLAN_CHECK_FAILED', planRefusal));
    const retiresVerdict = retiresTests.length ? checkPlanChange(plan, task.id, { retiresTests }) : null;
    if (typeof retiresVerdict === 'string') return abort(failAdd('INVALID_RETIRES_TESTS', retiresVerdict));
    const reopenedMilestone = milestone.status === 'completed';
    if (reopenedMilestone) milestone.status = 'in_progress';
    if (plan.overallStatus === 'completed') plan.overallStatus = 'in_progress';
    const result: TaskAddResult = {
      task, milestoneId: milestone.id, milestoneName: milestone.name, createdMilestone: picked.created, reopenedMilestone,
    };
    return { result, retiresTests };
  });
  if (!added) return failAdd('no_plan', 'The plan could not be edited.');
  if ('ok' in added) return added;
  const retires = fileRetiresProposal(targetDir, added.result.task.id, added.retiresTests);
  return { ok: true, result: added.result, fastPath: options.fastPath === true, retires };
}

function buildTask(
  plan: MasterPlan, o: AddTaskOptions, agent: SubagentType, title: string, links: { deps: string[]; fixes: TaskFix[]; timeout?: number },
): { task: MasterPlanTask; retiresTests: string[] } | AddFailure {
  const retiresTests = [...new Set(splitList(o.retiresTests).map((p) => p.replace(/\\/g, '/')))];
  const specRefs = [...new Set(splitList(o.specRefs))];
  const acceptanceCriteria = (Array.isArray(o.accept) ? o.accept : o.accept ? [o.accept] : [])
    .map((item) => item.trim())
    .filter(Boolean);
  const complexity = o.complexity?.trim().toLowerCase();
  const kind = o.kind?.trim().toLowerCase();
  const notes = (o.notes ?? '').trim();
  if (kind === 'manual' && !notes) {
    return failAdd('MANUAL_NEEDS_NOTES', 'A manual check needs --notes saying what the person must confirm');
  }
  const files = splitList(o.files);
  const badDoc = agent === 'documenter' ? files.find((f) => !isDocPath(f)) : undefined;
  if (badDoc) {
    return failAdd('DOC_TARGET_REQUIRED', `A documenter task may only target docs; "${badDoc}" is not a doc path`);
  }
  let verify = (o.verify ?? '').trim();
  if (kind === 'docs' && !verify) verify = defaultDocsCheck(files);
  const task: MasterPlanTask = {
    id: generateNextTaskId(plan),
    title,
    description: (o.description ?? '').trim(),
    assignedSubagent: agent,
    dependencies: links.deps,
    targetFiles: files,
    status: 'pending',
    verificationCommand: verify,
    notes,
    ...(o.fastPath === true ? { fastPath: true } : {}),
    ...(links.timeout !== undefined ? { verifyTimeoutMs: links.timeout } : {}),
    ...(specRefs.length ? { specRefs } : {}),
    ...(complexity ? { complexity: complexity as TaskComplexity } : {}),
    ...(kind ? { verificationKind: kind as VerificationKind } : {}),
    ...(links.fixes.length ? { fixes: links.fixes } : {}),
    ...(acceptanceCriteria.length ? { acceptanceCriteria } : {}),
  };
  const problems = validateMasterPlanTask(task);
  if (problems.length) return failAdd('INVALID_TASK', problems.join('; '));
  return { task, retiresTests };
}
