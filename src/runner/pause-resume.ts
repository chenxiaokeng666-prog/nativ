import fs from 'node:fs';
import path from 'node:path';
import { notifyHuman, type NotifyEvent } from '../core/notify.js';
import { isTimeout } from '../core/verify-timeout.js';
import { probeWaitMs, type LimitDetection } from './limit.js';
import type { RunnerRecord } from './types.js';

/** Added to a parsed reset time so the first resume does not land inside the limit. */
export const RESUME_MARGIN_MS = 60_000;
export const LONG_PAUSE_MS = 60 * 60_000;
/** A resumed process that fails this soon is treated as a dead session: dispatch fresh. */
export const QUICK_FAIL_MS = 10_000;
export const STOPPED_BLOCK_REASON = 'Worker stopped twice without finishing';
export const TIMEOUT_BLOCK_REASON = 'Verification timed out twice (gate)';

export interface TimerHandle {
  clear(): void;
}

/** Clock, timers and side effects; tests inject fakes for all of them. */
export interface PauseDeps {
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => TimerHandle;
  notify?: (taskId: string, summary: string) => Promise<void>;
  blockTask?: (taskId: string, reason: string) => Promise<void>;
  /** One tool-less call that answers whether the limit is gone. */
  probe?: () => Promise<boolean>;
  /** True when a provider's sign-in works again; defaults to the provider access lookup. */
  authCheck?: (provider: string) => Promise<boolean>;
  /** True when another owner (the queue) resumes and notifies: no timers, no notice. */
  manual?: boolean;
}

export function resumePrompt(taskId: string): string {
  return `You were paused by a usage limit. Continue task ${taskId} where you stopped; ` +
    `finish with nativ task complete ${taskId}.`;
}

/** The dispatch command without any `--resume <id>`: a fresh session in the same worktree. */
export function withoutResume(command: string): string {
  return command.replace(/\s--resume\s+\S+/g, '');
}

/** The dispatch command with `--resume <id>`, replacing an earlier one. */
export function resumeCommand(command: string, sessionId: string): string {
  return `${withoutResume(command)} --resume ${sessionId}`;
}

/** True when a resumed process failed this soon after start: its session is gone. */
export function isQuickResumeFail(record: RunnerRecord, now: number): boolean {
  if (!/\s--resume\s/.test(record.command)) return false;
  return now - Date.parse(record.startedAt) < QUICK_FAIL_MS;
}

/** When to try again: a parsed reset plus a margin, else the probe wait for this failure count. */
export function planResumeAt(
  detection: LimitDetection, now: number, probeFailures: number, startMs?: number,
): number {
  if (detection.limited && detection.resumeAt !== null) return detection.resumeAt + RESUME_MARGIN_MS;
  return now + probeWaitMs(probeFailures, startMs);
}

export function pauseNotice(resumeAt: number): string {
  const at = new Date(resumeAt);
  const time = at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const day = at.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  return `Usage limit reached. The queue resumes at ${time} on ${day}.`;
}

/** True for a run that ended on a verification timeout: not a failed attempt. */
export function isVerifyTimeout(record: Pick<RunnerRecord, 'verification'>): boolean {
  const verification = record.verification;
  return Boolean(verification && !verification.success && isTimeout(verification.error));
}

/** Persisted paused records under the runs directory, oldest first. */
export function loadPausedRuns(runsDir: string): RunnerRecord[] {
  let files: string[];
  try {
    files = fs.readdirSync(runsDir).filter((f) => f.endsWith('.json'));
  } catch {
    return [];
  }
  const paused: RunnerRecord[] = [];
  for (const file of files) {
    try {
      const record = JSON.parse(fs.readFileSync(path.join(runsDir, file), 'utf8')) as RunnerRecord;
      if (record?.status === 'paused' && record.taskId) paused.push(record);
    } catch {
      // A corrupt run file is skipped, as restoreHistory does.
    }
  }
  return paused.sort((a, b) => (a.pausedAt ?? '').localeCompare(b.pausedAt ?? ''));
}

function defaultSetTimer(fn: () => void, ms: number): TimerHandle {
  const timer = setTimeout(fn, ms);
  timer.unref?.();
  return { clear: () => clearTimeout(timer) };
}

async function defaultBlockTask(root: string, taskId: string, reason: string): Promise<void> {
  const { runTaskBlock } = await import('../commands/task/task-lifecycle.js');
  await runTaskBlock(taskId, reason, root);
}

async function defaultNotify(root: string, taskId: string, summary: string): Promise<void> {
  // queue_paused joins NotifyEvent with the notify task; until then config filters it out.
  const event = 'queue_paused' as NotifyEvent;
  await notifyHuman(root, { event, taskId, summary });
}

/** Paused runs, their resume timers and the per-task counters around them. */
export class PauseBook {
  readonly now: () => number;
  readonly blockTask: (taskId: string, reason: string) => Promise<void>;
  private readonly setTimer: (fn: () => void, ms: number) => TimerHandle;
  private readonly notify: (taskId: string, summary: string) => Promise<void>;
  private readonly probe: (() => Promise<boolean>) | undefined;
  private readonly manual: boolean;
  private readonly paused = new Map<string, { record: RunnerRecord; timer: TimerHandle | null }>();
  private readonly probeFailures = new Map<string, number>();
  private readonly probeStarts = new Map<string, number>();
  private readonly stops = new Map<string, number>();

  constructor(root: string, deps: PauseDeps = {}) {
    this.now = deps.now ?? Date.now;
    this.setTimer = deps.setTimer ?? defaultSetTimer;
    this.notify = deps.notify ?? ((taskId, summary) => defaultNotify(root, taskId, summary));
    this.blockTask = deps.blockTask ?? ((taskId, reason) => defaultBlockTask(root, taskId, reason));
    this.probe = deps.probe;
    this.manual = deps.manual === true;
  }

  get(taskId: string): RunnerRecord | null {
    return this.paused.get(taskId)?.record ?? null;
  }

  list(): RunnerRecord[] {
    return [...this.paused.values()].map((p) => p.record);
  }

  /** Marks the record paused and schedules `resume`; a pause over an hour notifies once. */
  pause(record: RunnerRecord, detection: LimitDetection, resume: (taskId: string) => void): void {
    const now = this.now();
    const failures = detection.limited && detection.resumeAt === null
      ? this.probeFailures.get(record.taskId) ?? 0
      : 0;
    if (detection.limited && detection.resumeAt === null) this.probeFailures.set(record.taskId, failures + 1);
    record.status = 'paused';
    record.pausedAt = new Date(now).toISOString();
    record.resumeAt = planResumeAt(detection, now, failures, this.probeStarts.get(record.taskId));
    record.pauseReason = 'usage_limit';
    record.pid = null;
    this.schedule(record, resume);
    if (this.manual || record.resumeAt - now <= LONG_PAUSE_MS) return;
    this.notify(record.taskId, pauseNotice(record.resumeAt)).catch(() => {
      // A notification failure must not lose the pause; the record already holds resumeAt.
    });
  }

  /** Holds a record for a sign-in pause: no timer, the auth watch resumes it. */
  holdForAuth(record: RunnerRecord): void {
    record.status = 'paused';
    record.pausedAt = new Date(this.now()).toISOString();
    record.resumeAt = null;
    record.pauseReason = 'usage_limit';
    record.pid = null;
    this.paused.get(record.taskId)?.timer?.clear();
    this.paused.set(record.taskId, { record, timer: null });
  }

  /** Re-arms a paused record loaded from disk. */
  adopt(record: RunnerRecord, resume: (taskId: string) => void): void {
    this.schedule(record, resume);
  }

  /** Removes the record from the book and returns it, or null when it is not paused. */
  take(taskId: string): RunnerRecord | null {
    const entry = this.paused.get(taskId);
    if (!entry) return null;
    entry.timer?.clear();
    this.paused.delete(taskId);
    return entry.record;
  }

  /** The first probe wait for a task, read from settings when its run starts. */
  setProbeStart(taskId: string, ms: number): void {
    this.probeStarts.set(taskId, ms);
  }

  /** A run that finished without a limit: the probe wait starts over. */
  cleared(taskId: string): void {
    this.probeFailures.delete(taskId);
  }

  /** Counts a stop without finishing; true while one resume is still allowed. */
  allowStopResume(taskId: string): boolean {
    const count = (this.stops.get(taskId) ?? 0) + 1;
    this.stops.set(taskId, count);
    return count <= 1;
  }

  clearAll(): void {
    for (const entry of this.paused.values()) entry.timer?.clear();
  }

  private schedule(record: RunnerRecord, resume: (taskId: string) => void): void {
    this.paused.get(record.taskId)?.timer?.clear();
    if (this.manual) {
      this.paused.set(record.taskId, { record, timer: null });
      return;
    }
    const wait = Math.max(0, (record.resumeAt ?? this.now()) - this.now());
    const timer = this.setTimer(() => void this.fire(record, resume), wait);
    this.paused.set(record.taskId, { record, timer });
  }

  private async fire(record: RunnerRecord, resume: (taskId: string) => void): Promise<void> {
    if (!this.paused.has(record.taskId)) return;
    if (this.probe && !(await this.probe())) {
      this.pause(record, { limited: true, resumeAt: null }, resume);
      return;
    }
    resume(record.taskId);
  }
}

/** Writes a paused or resumed status line into a run's transcript, when it has one. */
export function writePauseStatus(
  transcript: { write(type: 'status', fields: Record<string, unknown>): void } | null,
  state: 'paused' | 'resumed',
  reason?: string,
): void {
  transcript?.write('status', { state, ...(reason ? { reason } : {}) });
}
