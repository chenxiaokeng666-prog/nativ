import fs from 'node:fs';
import path from 'node:path';
import { resolveState, statePath, type StateName } from '../modules/state/index.js';
import { writeJsonAtomicSync } from '../core/lock-manager.js';
import { isSuspended } from '../modules/governance/index.js';
import { stopReason, type StopReason, type StopState } from './stop-rules.js';

export const STALE_AFTER_MS = 2 * 60_000;
export type QueueHost = 'cli' | 'studio';

export interface QueueState {
  v: 1;
  state: string;
  host: QueueHost;
  pid: number;
  startedAt: string;
  heartbeatAt: string;
  baseBranch?: string;
  concurrency?: number;
  milestoneId?: string;
  branches?: Record<string, string>;
  resumeAt?: string;
  probeWaitMs?: number;
  fixRounds?: Record<string, number>;
  unmerged?: string[];
  aborted?: string[];
  resumed?: Record<string, number>;
  holding?: { taskId: string; why: string }[];
  stopRequested: boolean;
  stopNow: boolean;
  takeover?: { at: string; fromPid: number; fromHost: string };
  pauseRequested?: boolean;
  stopReason?: string;
}

export type AcquireResult = { ok: true; state: QueueState } | { ok: false; reason: string };

const sp = (root: string, name: StateName) => statePath(resolveState(root), name);
const lockPath = (root: string) => sp(root, 'queueLock');
const queueFile = (root: string) => sp(root, 'queue');

export function readQueueState(root: string): QueueState | null {
  const file = queueFile(root);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8')) as QueueState;
}

export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err: any) {
    return err.code === 'EPERM';
  }
}

function heartbeatAge(root: string, state: QueueState | null, now: number): number {
  if (state) return now - Date.parse(state.heartbeatAt);
  return now - fs.statSync(lockPath(root)).mtimeMs;
}

/** A lock is stale only when its heartbeat is old and its process is gone. */
function isStale(root: string, state: QueueState | null, now: number): boolean {
  if (heartbeatAge(root, state, now) < STALE_AFTER_MS) return false;
  return !state || !pidAlive(state.pid);
}

function holderMessage(state: QueueState | null): string {
  if (!state) return 'The queue is already running.';
  const where = state.host === 'studio' ? 'the Studio' : 'the command line';
  const time = new Date(state.startedAt).toTimeString().slice(0, 5);
  return `The queue is already running from ${where} since ${time}.`;
}

function takeLock(root: string): boolean {
  try {
    fs.mkdirSync(lockPath(root));
    return true;
  } catch (err: any) {
    if (err.code === 'EEXIST') return false;
    throw err;
  }
}

export function acquireOrchestrator(
  root: string,
  host: QueueHost,
  init: Partial<QueueState> = {},
  now = Date.now(),
): AcquireResult {
  fs.mkdirSync(path.dirname(queueFile(root)), { recursive: true });
  let takeover: QueueState['takeover'];
  if (!takeLock(root)) {
    const old = readQueueState(root);
    if (!isStale(root, old, now)) return { ok: false, reason: holderMessage(old) };
    fs.rmSync(lockPath(root), { recursive: true, force: true });
    if (!takeLock(root)) return { ok: false, reason: holderMessage(readQueueState(root)) };
    const at = new Date(now).toISOString();
    takeover = { at, fromPid: old?.pid ?? 0, fromHost: old?.host ?? 'unknown' };
  }
  const iso = new Date(now).toISOString();
  const state: QueueState = {
    v: 1, state: 'starting', host, pid: process.pid, startedAt: iso, heartbeatAt: iso,
    stopRequested: false, stopNow: false, ...init,
  };
  if (takeover) state.takeover = takeover;
  writeJsonAtomicSync(queueFile(root), state);
  return { ok: true, state };
}

/** Holder only: merges a patch and refreshes the heartbeat. */
export function heartbeat(root: string, patch: Partial<QueueState> = {}, now = Date.now()): QueueState {
  const state = readQueueState(root);
  if (!state) throw new Error('Cannot heartbeat: .nativ/queue.json does not exist.');
  const next = { ...state, ...patch, heartbeatAt: new Date(now).toISOString() };
  writeJsonAtomicSync(queueFile(root), next);
  return next;
}

export function releaseOrchestrator(root: string, now = Date.now()): void {
  const state = readQueueState(root);
  const stopped = { ...state, state: 'stopped', heartbeatAt: new Date(now).toISOString() };
  if (state) writeJsonAtomicSync(queueFile(root), stopped);
  fs.rmSync(lockPath(root), { recursive: true, force: true });
}

export function requestStop(root: string, opts: { now?: number; stopNow?: boolean } = {}): QueueState {
  const state = readQueueState(root);
  if (!state) throw new Error('The queue is not running.');
  const next = { ...state, stopRequested: true, stopNow: opts.stopNow ?? state.stopNow };
  writeJsonAtomicSync(queueFile(root), next);
  return next;
}

/** The one way the loop stops for a rule: asks the queue to stop and records why. */
export function stopOnRule(root: string, facts: StopState): StopReason | null {
  const reason = stopReason({ ...facts, suspended: isSuspended(root) });
  if (!reason) return null;
  requestStop(root);
  heartbeat(root, { stopReason: reason.code });
  return reason;
}

export function queueOwnsLoop(root: string, now = Date.now()): boolean {
  if (!fs.existsSync(lockPath(root))) return false;
  const state = readQueueState(root);
  if (state?.state === 'stopped') return false;
  return !isStale(root, state, now);
}
