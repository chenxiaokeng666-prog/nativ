// Scorecard use case: first try, scope, cost and quality per role and model. Data only.
import path from 'node:path';
import { loadPlan, resolveMainRoot, resolveState, statePath } from '../modules/state/index.js';
import { scoreTasksOf } from '../modules/gate/index.js';
import { loadSettings } from '../modules/settings/index.js';
import {
  readEvents, foldScorecard, recordedDoers, refreshRollup, scoresWithRollup,
} from '../modules/insights/index.js';
import type { Scorecard, ScorecardBy, TaskScore } from '../modules/insights/index.js';
import type { Rendered } from './task-text.js';

export interface ScorecardOptions {
  by?: string;
  milestone?: string;
  since?: string;
  task?: string;
  json?: boolean;
}

export type ScorecardResult = { scorecard: Scorecard } | { task: TaskScore } | { error: string };

const BY_VALUES = ['role', 'model', 'effort', 'both'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function thresholdsOf(root: string) {
  const { minRate, fewTasks } = loadSettings(root).benchmarks;
  return { minRate, fewTasks };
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

/** The scorecard of the project that owns dir (a worktree reads its main root). */
export function readScorecard(dir: string | undefined, options: ScorecardOptions = {}): ScorecardResult {
  return buildScorecard(resolveMainRoot(path.resolve(dir || process.cwd())), options);
}

/** The result as JSON lines; an error is one failed line. */
export function renderScorecardJson(result: ScorecardResult): Rendered {
  if ('error' in result) return { lines: [{ text: `✖ ${result.error}`, err: true }], failed: true };
  const body = 'task' in result ? result.task : result.scorecard;
  return { lines: [{ text: JSON.stringify(body, null, 2) }], failed: false };
}
