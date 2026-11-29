// Per-task scorecard rollup in .nativ/scorecard.json; see design/scorecard.md#storage.
import fs from 'node:fs';
import path from 'node:path';
import { listSegments, readEvents } from '../activity/event-log.js';
import type { ActivityEvent } from '../activity/event-types.js';
import { resolveMainRoot } from '../root-resolver.js';
import { foldScorecard } from './fold.js';
import type { ScoreTask, TaskScore } from './types.js';

export const LOCK_BUDGET_MS = 2000;
const ROLLUP_VERSION = 1;

export type RollupRecord = TaskScore & { upTo: string };

export interface Rollup {
  v: 1;
  coveredThrough: string | null;
  tasks: Record<string, RollupRecord>;
}

function nativDir(root: string): string {
  return path.join(resolveMainRoot(root), '.nativ');
}

export function rollupPath(root: string): string {
  return path.join(nativDir(root), 'scorecard.json');
}

function emptyRollup(): Rollup {
  return { v: 1, coveredThrough: null, tasks: {} };
}

/** Reads the rollup; null when missing or unreadable. */
export function readRollup(root: string): Rollup | null {
  try {
    const data = JSON.parse(fs.readFileSync(rollupPath(root), 'utf8'));
    if (data?.v !== ROLLUP_VERSION || typeof data.tasks !== 'object') return null;
    return data as Rollup;
  } catch {
    return null;
  }
}

/** The watermark alone; the hook prune reads nothing else. */
export function readCoveredThrough(root: string): string | null {
  return readRollup(root)?.coveredThrough ?? null;
}

function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// Returns false on a miss so the caller skips and retries on the next trigger.
function acquire(lock: string): boolean {
  const end = Date.now() + LOCK_BUDGET_MS;
  while (Date.now() < end) {
    try {
      fs.mkdirSync(lock);
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') return false;
      sleep(25);
    }
  }
  return false;
}

function lastEventAt(events: ActivityEvent[], taskId: string): string {
  let last = '';
  for (const e of events) {
    if (e.task?.id === taskId && e.at > last) last = e.at;
  }
  return last;
}

function recordKey(old: Rollup, score: TaskScore): string {
  const prior = old.tasks[score.taskId];
  if (!prior || prior.milestoneId === score.milestoneId) return score.taskId;
  return `${score.taskId}@${score.milestoneId}`;
}

/** Folds the log into the rollup; a record already covering the events is never replaced. */
export function mergeRollup(
  old: Rollup,
  events: ActivityEvent[],
  tasks: ScoreTask[],
  through: string | null,
): Rollup {
  const next: Rollup = { v: 1, coveredThrough: through ?? old.coveredThrough, tasks: { ...old.tasks } };
  for (const score of foldScorecard(events, tasks).tasks) {
    if (score.attempts.length === 0) continue;
    const key = recordKey(old, score);
    const upTo = lastEventAt(events, score.taskId);
    if ((next.tasks[key]?.upTo ?? '') >= upTo) continue;
    next.tasks[key] = { ...score, upTo };
  }
  return next;
}

/** Rollup records overlaid with the fold of the events still in the log. */
export function scoresWithRollup(root: string, events: ActivityEvent[], tasks: ScoreTask[]): TaskScore[] {
  const merged = mergeRollup(readRollup(root) ?? emptyRollup(), events, tasks, null);
  return Object.values(merged.tasks).map(({ upTo: _upTo, ...score }) => score);
}

function writeAtomic(file: string, rollup: Rollup): void {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(rollup)}\n`);
  fs.renameSync(tmp, file);
}

/** Refreshes .nativ/scorecard.json under the lock; false when the lock was missed. */
export function refreshRollup(root: string, tasks: ScoreTask[]): boolean {
  const dir = nativDir(root);
  fs.mkdirSync(dir, { recursive: true });
  const lock = path.join(dir, 'scorecard.lock');
  if (!acquire(lock)) return false;
  try {
    const names = listSegments(path.join(dir, 'events'));
    const through = names.length ? names[names.length - 1] : null;
    const { events } = readEvents(root);
    const next = mergeRollup(readRollup(root) ?? emptyRollup(), events, tasks, through);
    writeAtomic(rollupPath(root), next);
    return true;
  } finally {
    fs.rmSync(lock, { recursive: true, force: true });
  }
}
