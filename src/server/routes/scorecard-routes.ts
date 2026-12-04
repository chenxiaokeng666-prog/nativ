import { readEvents } from '../../core/activity/event-log.js';
import { scoreTasksOf } from '../../core/milestone-archive.js';
import { foldScorecard } from '../../core/scorecard/fold.js';
import { loadSettings } from '../../core/settings/load.js';
import { recordedDoers, scoresWithRollup } from '../../core/scorecard/rollup.js';
import type { ScorecardBy } from '../../core/scorecard/types.js';
import { usageWindow } from '../../core/scorecard/usage-window.js';
import { HttpError } from '../http-utils.js';
import { readPlan } from '../plan-utils.js';

const BY_VALUES = ['role', 'model', 'both'];
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function requirePlan(root: string) {
  const plan = readPlan(root);
  if (!plan) throw new HttpError(500, 'PLAN_UNREADABLE', 'The master plan could not be read');
  return plan;
}

/** GET /api/pipeline/scorecard: read-only, folded from the event log and the plan. */
export function handleScorecard(root: string, params: URLSearchParams) {
  const by = params.get('by') ?? 'both';
  if (!BY_VALUES.includes(by)) {
    throw new HttpError(400, 'VALIDATION_ERROR', `"by" must be one of ${BY_VALUES.join(', ')}`);
  }
  const since = params.get('since');
  if (since !== null && (!DAY_PATTERN.test(since) || Number.isNaN(Date.parse(since)))) {
    throw new HttpError(400, 'VALIDATION_ERROR', '"since" must be a date as YYYY-MM-DD');
  }
  const milestone = params.get('milestone');
  let tasks = scoreTasksOf(requirePlan(root));
  if (milestone !== null) {
    tasks = tasks.filter((t) => t.milestoneId === milestone);
    if (tasks.length === 0) {
      throw new HttpError(400, 'MILESTONE_NOT_FOUND', `No milestone "${milestone}"`);
    }
  }
  const all = readEvents(root).events;
  const events = since === null ? all : all.filter((e) => e.at >= since);
  const { minRate, fewTasks } = loadSettings(root).benchmarks;
  const folded = foldScorecard(events, tasks, by as ScorecardBy, recordedDoers(root), { minRate, fewTasks });
  return { ok: true, scorecard: folded.scorecard };
}

/** GET /api/pipeline/scorecard/task: one task's score with every attempt. */
export function handleScorecardTask(root: string, params: URLSearchParams) {
  const id = params.get('id')?.trim();
  if (!id) throw new HttpError(400, 'VALIDATION_ERROR', '"id" is required');
  const tasks = scoreTasksOf(requirePlan(root));
  const scores = scoresWithRollup(root, readEvents(root).events, tasks);
  const task = scores.find((s) => s.taskId === id);
  if (!task) throw new HttpError(400, 'TASK_NOT_FOUND', `No scored task "${id}"`);
  return { ok: true, task };
}

/** GET /api/pipeline/usage: share of the limit window spent, read-only. */
export function handleUsage(root: string) {
  return { ok: true, usage: usageWindow(readEvents(root).events, new Date()) };
}
