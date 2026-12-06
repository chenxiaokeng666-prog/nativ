import { resolveState, statePath } from '../modules/state/index.js';
import path from 'node:path';
import pc from 'picocolors';
import { readEvents } from '../core/activity/event-log.js';
import { loadPlan } from '../core/lock-manager.js';
import { scoreTasksOf } from '../core/milestone-archive.js';
import { resolveMainRoot } from '../core/root-resolver.js';
import { loadSettings } from '../core/settings/load.js';
import { foldScorecard } from '../core/scorecard/fold.js';
import { recordedDoers, refreshRollup, scoresWithRollup } from '../core/scorecard/rollup.js';
import type { Scorecard, ScorecardBy, TaskScore } from '../core/scorecard/types.js';
import { renderScorecard, renderTaskScore } from './scorecard-render.js';

function thresholdsOf(root: string) {
  const { minRate, fewTasks } = loadSettings(root).benchmarks;
  return { minRate, fewTasks };
}

export interface ScorecardOptions {
  by?: string;
  milestone?: string;
  since?: string;
  task?: string;
  json?: boolean;
}

export type ScorecardResult = { scorecard: Scorecard } | { task: TaskScore } | { error: string };

const BY_VALUES = ['role', 'model', 'both'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function fail(message: string): void {
  console.error(pc.red(`✖ ${message}`));
  process.exitCode = 1;
}

/** The scorecard for the filters, or an error message. */
export function buildScorecard(root: string, options: ScorecardOptions = {}): ScorecardResult {
  const by = (options.by ?? 'both') as ScorecardBy;
  if (!BY_VALUES.includes(by)) return { error: `--by must be one of: ${BY_VALUES.join(', ')}` };
  if (options.since && !DAY.test(options.since)) return { error: '--since must be YYYY-MM-DD' };
  const plan = loadPlan(statePath(resolveState(root), 'plan'));
  if (!plan) return { error: 'No master plan found' };
  if (options.milestone && !plan.milestones.some((m) => m.id === options.milestone)) {
    return { error: `Milestone [${options.milestone}] not found` };
  }
  const allTasks = scoreTasksOf(plan);
  refreshRollup(root, allTasks);
  const all = readEvents(root).events;
  if (options.task) {
    const found = scoresWithRollup(root, all, allTasks).find((s) => s.taskId === options.task);
    return found ? { task: found } : { error: `No score for task [${options.task}]` };
  }
  const tasks = options.milestone ? allTasks.filter((t) => t.milestoneId === options.milestone) : allTasks;
  const ids = new Set(tasks.map((t) => t.id));
  const events = all.filter((e) => {
    if (options.since && e.at < options.since) return false;
    return !options.milestone || !e.task || ids.has(e.task.id);
  });
  const seen = new Set(events.map((e) => e.task?.id));
  const scoped = options.since ? tasks.filter((t) => seen.has(t.id)) : tasks;
  return { scorecard: foldScorecard(events, scoped, by, recordedDoers(root), thresholdsOf(root)).scorecard };
}

/** `nativ scorecard`: first try, scope, cost and quality per role and model. */
export function runScorecard(targetDirArg?: string, options: ScorecardOptions = {}): void {
  const root = resolveMainRoot(path.resolve(targetDirArg || process.cwd()));
  const result = buildScorecard(root, options);
  if ('error' in result) return fail(result.error);
  if (options.json) {
    console.log(JSON.stringify('task' in result ? result.task : result.scorecard, null, 2));
    return;
  }
  console.log('task' in result ? renderTaskScore(result.task) : renderScorecard(result.scorecard));
}
