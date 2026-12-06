import fs from 'node:fs';
import path from 'node:path';
import { statePath, resolveState } from '../modules/state/index.js';
import { spawn, spawnSync } from 'node:child_process';
import pc from 'picocolors';
import { appendEvent } from '../core/activity/event-log.js';
import { EVENT_LOG_VERSION, type QueueData } from '../core/activity/event-types.js';
import { loadPlan, withPlanLock } from '../core/lock-manager.js';
import { resolveRole, resolveWorkerModel } from '../core/model-routing.js';
import { notifyHuman, type NotifyEvent } from '../core/notify.js';
import { resolveMainRoot } from '../core/root-resolver.js';
import { loadSettings } from '../core/settings/load.js';
import { mergeAgentWorktree } from '../core/worktree-merge.js';
import { completeWithChain } from '../providers/registry.js';
import { AgentSupervisor } from '../runner/agent-supervisor.js';
import { readCooldownMs } from '../runner/limit.js';
import { attachActivityLog } from '../runner/activity-bridge.js';
import { checkMilestone, defaultCheckDeps } from '../runner/milestone-check.js';
import type { CheckOutcome } from '../runner/milestone-check.js';
import { archiveAndAdvance, defaultFinishDeps, documenterStep } from '../runner/milestone-finish.js';
import { ensureMilestoneBranch } from '../runner/milestone-branch.js';
import {
  acquireOrchestrator, heartbeat, queueOwnsLoop, readQueueState, releaseOrchestrator, requestStop,
  type QueueState,
} from '../runner/orchestrator.js';
import {
  QueueRunner, rootStopFlag, setOwnerPause, type QueueDeps, type QueueMilestone,
} from '../runner/queue-runner.js';
import { runTaskBlock, runTaskStart } from './task/task-lifecycle.js';

export interface QueueConfig {
  concurrency: number;
  branchPrefix: string;
  maxFixRounds: number;
  docFiles?: string[];
  regressionCommand?: string;
  pauseBetweenMilestones: boolean;
}

export interface QueueStartOptions {
  concurrency?: number | string;
  engine?: string;
  detach?: boolean;
}

const DEFAULTS: QueueConfig = {
  concurrency: 2, branchPrefix: 'nativ/',
  maxFixRounds: 1, pauseBetweenMilestones: false,
};

function bad(key: string, rule: string): never {
  throw new Error(`Invalid queue config: ${key} ${rule}.`);
}

function intIn(key: string, value: unknown, min: number, max: number): number {
  const n = typeof value === 'string' && value.trim() ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) {
    bad(key, `must be a whole number from ${min} to ${max}`);
  }
  return n;
}

function text(key: string, value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) bad(key, 'must be a non-empty string');
  return value as string;
}

/** `.nativ/config.json` `queue` with defaults; a value out of range fails naming its key. */
export function loadQueueConfig(root: string, overrides: QueueStartOptions = {}): QueueConfig {
  // Validate every setting before a caller takes the queue lock; a bad one must not strand it.
  loadSettings(resolveMainRoot(root));
  const file = statePath(resolveState(root), 'config');
  const raw = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8'))?.queue ?? {} : {};
  const c: QueueConfig = { ...DEFAULTS };
  if (raw.concurrency !== undefined) c.concurrency = intIn('queue.concurrency', raw.concurrency, 1, 8);
  if (overrides.concurrency !== undefined) {
    c.concurrency = intIn('--concurrency', overrides.concurrency, 1, 8);
  }
  if (raw.branchPrefix !== undefined) c.branchPrefix = text('queue.branchPrefix', raw.branchPrefix);
  if (raw.maxFixRounds !== undefined) c.maxFixRounds = intIn('queue.maxFixRounds', raw.maxFixRounds, 0, 3);
  if (raw.docFiles !== undefined) {
    const ok = Array.isArray(raw.docFiles) && raw.docFiles.every((f: unknown) => typeof f === 'string');
    if (!ok) bad('queue.docFiles', 'must be a list of file paths');
    c.docFiles = raw.docFiles;
  }
  if (raw.regressionCommand !== undefined) {
    c.regressionCommand = text('queue.regressionCommand', raw.regressionCommand);
  }
  if (raw.pauseBetweenMilestones !== undefined) {
    if (typeof raw.pauseBetweenMilestones !== 'boolean') {
      bad('queue.pauseBetweenMilestones', 'must be true or false');
    }
    c.pauseBetweenMilestones = raw.pauseBetweenMilestones;
  }
  if (overrides.engine !== undefined && !['cli', 'native'].includes(overrides.engine)) {
    bad('--engine', 'must be cli or native');
  }
  return c;
}

function git(root: string, args: string[]): { ok: boolean; out: string } {
  const res = spawnSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
  return { ok: res.status === 0, out: (res.stdout ?? '').trim() };
}

function readPlan(root: string) {
  return loadPlan(statePath(resolveState(root), 'plan'), { silent: true });
}

function activeMilestone(root: string): QueueMilestone | null {
  const plan = readPlan(root);
  const m = plan?.milestones.find((x) => x.id === plan.activeMilestoneId);
  if (!m || m.archived) return null;
  return {
    id: m.id,
    name: m.name,
    tasks: m.tasks.map((t) => ({
      id: t.id, title: t.title, status: t.status, dependencies: t.dependencies ?? [],
      targetFiles: t.targetFiles ?? [], assignedSubagent: t.assignedSubagent, complexity: t.complexity,
    })),
  };
}

/** The queue's own claims run as a runner child, so the orchestrator lock does not refuse them. */
async function asRunner<T>(runId: string, fn: () => Promise<T>): Promise<T> {
  const before = process.env.NATIV_RUN_ID;
  process.env.NATIV_RUN_ID = runId;
  try {
    return await fn();
  } finally {
    if (before === undefined) delete process.env.NATIV_RUN_ID;
    else process.env.NATIV_RUN_ID = before;
  }
}

async function claimTask(root: string, taskId: string, agent: string): Promise<void> {
  await asRunner(agent, () => runTaskStart(taskId, root, { agent }));
  const task = activeMilestone(root)?.tasks.find((t) => t.id === taskId);
  if (task?.status === 'in_progress') return;
  process.exitCode = 0;
  throw new Error(`Task ${taskId} could not be claimed`);
}

async function editTask(root: string, taskId: string, edit: (t: any) => void): Promise<void> {
  const planPath = statePath(resolveState(root), 'plan');
  await withPlanLock(planPath, (plan) => {
    const task = plan.milestones.flatMap((m) => m.tasks).find((t) => t.id === taskId);
    if (task) edit(task);
  });
}

function queueEvent(root: string, data: QueueData): void {
  const task = data.taskId ? { id: data.taskId } : undefined;
  appendEvent(root, {
    v: EVENT_LOG_VERSION, at: new Date().toISOString(), src: 'queue', lane: { id: 'queue' },
    kind: 'queue', data, ...(task ? { task } : {}),
  } as any);
}

function tasksSummary(m: QueueMilestone): string {
  return m.tasks.map((t) => `${t.id}: ${t.title} (${t.status})`).join('\n');
}

/** A hold whose reason is a message (not 'check_failed') is a setup problem: show it as is. */
function reportConfigHold(outcome: CheckOutcome, print: (s: string) => void): CheckOutcome {
  if (outcome.status === 'hold' && outcome.reason !== 'check_failed') print(pc.yellow(outcome.reason));
  return outcome;
}

/** The real side effects behind QueueRunner; tests pass a fake supervisor and no printing. */
export function defaultQueueDeps(
  root: string, config: QueueConfig, supervisor: QueueDeps['supervisor'], print: (s: string) => void = () => {},
): QueueDeps {
  const state = () => readQueueState(root) as QueueState;
  const finish = defaultFinishDeps(print);
  const architectModel = resolveRole(root, 'architect').model ?? undefined;
  // Read once while the queue starts, where an invalid setting is reported to the caller.
  const probeStartMs = readCooldownMs(root, resolveRole(root, 'worker').provider);
  let runs = 0;
  return {
    probeStartMs,
    supervisor,
    stopFlag: rootStopFlag(root),
    milestone: () => activeMilestone(root),
    store: {
      read: state,
      write: (patch) => heartbeat(root, patch),
      release: () => releaseOrchestrator(root),
    },
    now: () => Date.now(),
    newRunId: () => `q${Date.now().toString(36)}${(runs++).toString(36)}`,
    model: (task) => resolveWorkerModel(root, task as any),
    claim: (taskId, agent) => claimTask(root, taskId, agent),
    reclaim: (taskId) => editTask(root, taskId, (t) => {
      t.status = 'pending';
      delete t.claimedBy;
      delete t.claimedAt;
    }),
    block: (taskId, reason) => runTaskBlock(taskId, reason, root),
    refreshClaim: async (taskId) => {
      const agent = readPlan(root)?.milestones.flatMap((m) => m.tasks).find((t) => t.id === taskId)?.claimedBy;
      if (agent) await claimTask(root, taskId, agent);
    },
    merge: (taskId, intoDir) => {
      try {
        return { merged: mergeAgentWorktree(root, taskId, { intoDir }).merged };
      } catch (err: any) {
        print(pc.yellow(`Merge of ${taskId} failed: ${err?.message ?? err}`));
        return { merged: false };
      }
    },
    branchGone: (taskId) => !git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/agent/task-${taskId}`]).ok,
    ensureBranch: (s, milestoneId) => ensureMilestoneBranch(root, s, milestoneId),
    check: async (m, ref, fixRounds) => reportConfigHold(await checkMilestone({
      root, cwd: ref.worktreeDir, milestoneId: m.id, tasksSummary: tasksSummary(m),
      baseRef: state().baseBranch ?? 'main', branch: ref.branch, fixRounds,
      maxFixRounds: config.maxFixRounds,
      checkModel: resolveRole(root, 'verifier').model ?? undefined,
      checkProvider: resolveRole(root, 'verifier').provider,
      fixModel: architectModel,
    }, defaultCheckDeps(root, architectModel)), print),
    documenter: (m) => documenterStep(
      { root, milestoneId: m.id, milestoneName: m.name, docFiles: config.docFiles }, finish,
    ),
    archive: (m, ref, summary) => archiveAndAdvance({
      root, milestoneId: m.id, summary, branch: ref.branch, worktreeDir: ref.worktreeDir,
      regressionCommand: config.regressionCommand, pauseBetweenMilestones: config.pauseBetweenMilestones,
    }, finish),
    probe: async () => {
      try {
        await completeWithChain('architect', root, { prompt: 'Reply with ok.', model: architectModel });
        return true;
      } catch {
        return false;
      }
    },
    notify: (event: NotifyEvent, key, summary) => {
      notifyHuman(root, { event, taskId: key, summary }).catch((err) => {
        print(pc.yellow(`Notification failed: ${err?.message ?? err}`));
      });
    },
    event: (data) => {
      queueEvent(root, data);
      print(`${data.action}${data.taskId ? ` ${data.taskId}` : ''}${data.milestoneId ? ` ${data.milestoneId}` : ''}`);
    },
  };
}

function fail(message: string): void {
  console.error(pc.red(`✖ ${message}`));
  process.exitCode = 1;
}

function detach(root: string, options: QueueStartOptions): void {
  const held = readQueueState(root);
  if (held && queueOwnsLoop(root)) return fail('The queue is already running (see nativ queue status).');
  const args = [process.argv[1], 'queue', 'start'];
  if (options.concurrency !== undefined) args.push('--concurrency', String(options.concurrency));
  if (options.engine) args.push('--engine', options.engine);
  fs.mkdirSync(path.dirname(statePath(resolveState(root), 'queueLog')), { recursive: true });
  const log = fs.openSync(statePath(resolveState(root), 'queueLog'), 'a');
  const child = spawn(process.execPath, args, {
    cwd: root, detached: true, stdio: ['ignore', log, log], windowsHide: true,
  });
  child.unref();
  console.log(`The queue started in the background (pid ${child.pid}). Log: .nativ/queue.log`);
}

/** `nativ queue start`: hosts the supervisor and the queue loop in this process. */
export async function runQueueStart(targetDirArg?: string, options: QueueStartOptions = {}): Promise<void> {
  const root = resolveMainRoot(path.resolve(targetDirArg || process.cwd()));
  let config: QueueConfig;
  try {
    config = loadQueueConfig(root, options);
  } catch (err: any) {
    return fail(err.message);
  }
  if (options.detach) return detach(root, options);
  const base = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']).out || 'main';
  const got = acquireOrchestrator(root, 'cli', { concurrency: config.concurrency, baseBranch: base });
  if (!got.ok) return fail(got.reason);
  const supervisor = new AgentSupervisor({
    cwd: root, queueOwnsResume: true,
    ...(options.engine ? { defaultEngine: options.engine as 'cli' | 'native' } : {}),
  });
  attachActivityLog(supervisor, root);
  const stops = trapStop(root);
  console.log(pc.dim('The queue is running. Ctrl+C stops it after the active runs; twice stops now.'));
  try {
    await new QueueRunner(defaultQueueDeps(root, config, supervisor, (s) => console.log(s))).run();
  } finally {
    process.off('SIGINT', stops);
    supervisor.shutdown('Queue exited');
  }
}

function trapStop(root: string): () => void {
  let presses = 0;
  const handler = () => {
    presses++;
    requestStop(root, { stopNow: presses > 1 });
    console.log(presses > 1 ? 'Stopping the active runs now.' : 'Stopping after the active runs.');
  };
  process.on('SIGINT', handler);
  return handler;
}

/** What `nativ queue stop` will do, for the CLI line and the MCP tool. */
export function stopMessage(state: QueueState, now: boolean): string {
  if (now) return 'Stop requested: the active runs are aborted and the queue exits.';
  return 'Stop requested: the queue exits once the active runs finish.';
}

export interface QueueStopOptions { now?: boolean; json?: boolean }

export function runQueueStop(targetDirArg?: string, options: QueueStopOptions = {}): void {
  const root = resolveMainRoot(path.resolve(targetDirArg || process.cwd()));
  const state = readQueueState(root);
  if (!state || !queueOwnsLoop(root)) return notRunning(options.json);
  const next = requestStop(root, { stopNow: options.now === true });
  const message = stopMessage(next, options.now === true);
  if (options.json) console.log(JSON.stringify({ ok: true, stopNow: next.stopNow, message }));
  else console.log(message);
}

export interface QueuePauseOptions { resume?: boolean; afterStep?: boolean; json?: boolean }

export function pauseMessage(resume: boolean): string {
  if (resume) return 'Resumed: the queue dispatches again.';
  return 'Paused: nothing new is dispatched; active runs finish.';
}

export function runQueuePause(targetDirArg?: string, options: QueuePauseOptions = {}): void {
  const root = resolveMainRoot(path.resolve(targetDirArg || process.cwd()));
  if (!queueOwnsLoop(root)) return notRunning(options.json);
  const resume = options.resume === true;
  setOwnerPause(root, !resume, options.afterStep === true);
  const message = pauseMessage(resume);
  if (options.json) console.log(JSON.stringify({ ok: true, paused: !resume, message }));
  else console.log(message);
}

function notRunning(json?: boolean): void {
  if (json) console.log(JSON.stringify({ running: false }));
  else console.log('The queue is not running.');
}

export interface QueueStatusOptions { json?: boolean }

/** The queue state plus active and paused runs, or null when the queue is not running. */
export function queueStatus(root: string): (QueueState & { running: true; runs: unknown[] }) | null {
  const state = readQueueState(root);
  if (!state || !queueOwnsLoop(root)) return null;
  const live = ['spawning_worktree', 'running', 'verifying', 'merging', 'paused'];
  const runs = new AgentSupervisor({ cwd: root }).listRuns()
    .filter((r) => live.includes(r.status))
    .map((r) => ({ taskId: r.taskId, runId: r.runId, status: r.status }));
  return { ...state, running: true, runs };
}

export function runQueueStatus(targetDirArg?: string, options: QueueStatusOptions = {}): void {
  const root = resolveMainRoot(path.resolve(targetDirArg || process.cwd()));
  const status = queueStatus(root);
  if (!status) return notRunning(options.json);
  if (options.json) return console.log(JSON.stringify(status, null, 2));
  console.log(`The queue is ${status.state} (${status.host}, pid ${status.pid}).`);
  if (status.milestoneId) console.log(`Milestone: ${status.milestoneId}`);
  if (status.resumeAt) console.log(`Paused until ${status.resumeAt}`);
  for (const r of status.runs as { taskId: string; status: string }[]) console.log(`  ${r.taskId}: ${r.status}`);
  for (const h of status.holding ?? []) console.log(pc.yellow(`  holding ${h.taskId}: ${h.why}`));
  if ((status as { pauseRequested?: boolean }).pauseRequested) console.log('Paused by the owner.');
  if (status.stopRequested) console.log('A stop was requested.');
}
