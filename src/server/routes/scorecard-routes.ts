import { loadModelPrices, type ModelPricing } from '../../core/prices.js';
import {
  NOT_RECORDED, familyOf, lastClosedMilestone, minutesByTask, summarizeBenchmarks, type Suggestion,
} from '../../core/scorecard/benchmarks.js';
import { readEvents } from '../../core/activity/event-log.js';
import { scoreTasksOf } from '../../core/milestone-archive.js';
import { foldScorecard } from '../../core/scorecard/fold.js';
import { median } from '../../modules/insights/index.js';
import { loadTelemetry } from '../../core/telemetry.js';
import { loadSettings } from '../../core/settings/load.js';
import { recordedDoers, scoresWithRollup } from '../../core/scorecard/rollup.js';
import type { ScorecardBy, TaskScore } from '../../core/scorecard/types.js';
import { homeStats } from '../../core/scorecard/home-stats.js';
import { usageWindow } from '../../core/scorecard/usage-window.js';
import { HttpError } from '../http-utils.js';
import { AI_DIR, readPlan } from '../plan-utils.js';
import path from 'node:path';
import { STATE_NAMES, resolveState, statePath } from '../../modules/state/index.js';

const BY_VALUES = ['role', 'model', 'effort', 'both'];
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
  const { resetsAt, ...usage } = usageWindow(readEvents(root).events, new Date());
  return { ok: true, usage, resetsAt };
}

/** GET /api/pipeline/studio/home/stats: spend this week and today's model mix, read-only. */
export function handleHomeStats(root: string) {
  return { ok: true, ...homeStats(readEvents(root).events, new Date()) };
}

function priceMap(root: string): Record<string, ModelPricing> {
  return loadModelPrices(root);
}

function rateOf(scores: TaskScore[]): number | null {
  const known = scores.filter((s) => s.firstTry !== null);
  if (known.length === 0) return null;
  return known.filter((s) => s.firstTry).length / known.length;
}

function suggestionText(s: Suggestion | null): string | null {
  if (!s) return null;
  const saving = s.savingsPercent === null ? '' : `, about ${s.savingsPercent}% cheaper`;
  return `${s.role} could use ${s.to} instead of ${s.from}${saving}`;
}

function timeKey(score: TaskScore, by: 'model' | 'role'): string {
  const { doer } = score;
  if (by === 'role') return doer.role ?? NOT_RECORDED;
  if (doer.model === null) return NOT_RECORDED;
  if (doer.model === 'mixed') return 'several models';
  const family = familyOf(doer.model);
  return family ? `${family} · ${doer.model}` : doer.model;
}

/** Median wall time per summary row key; keys with no timed task are absent. */
export function medianWallByKey(scores: TaskScore[], by: 'model' | 'role'): Map<string, number> {
  const walls = new Map<string, number[]>();
  for (const s of scores) {
    if (!s.time) continue;
    const key = timeKey(s, by);
    walls.set(key, [...(walls.get(key) ?? []), s.time.wallMs]);
  }
  const out = new Map<string, number>();
  for (const [key, list] of walls) out.set(key, median(list) as number);
  return out;
}

/** GET /api/pipeline/benchmarks/summary: verdicts, first-try rows, trend and one suggestion. */
export function handleBenchmarksSummary(root: string, params: URLSearchParams) {
  const by = params.get('by') ?? 'model';
  if (by !== 'model' && by !== 'role') {
    throw new HttpError(400, 'VALIDATION_ERROR', '"by" must be one of model, role');
  }
  const plan = requirePlan(root);
  const scores = scoresWithRollup(root, readEvents(root).events, scoreTasksOf(plan));
  const ids = plan.milestones.map((m) => m.id);
  const milestoneId = plan.activeMilestoneId ?? null;
  const lastMilestoneId = lastClosedMilestone(plan.milestones, milestoneId, scores);
  const telemetry = loadTelemetry(statePath(resolveState(root), 'telemetry'));
  const { minRate, targets } = loadSettings(root).benchmarks;
  const summary = summarizeBenchmarks({
    scores, milestoneId, lastMilestoneId, settings: { minRate, targets }, by, prices: priceMap(root),
    minutesByTask: minutesByTask(telemetry.tasks.filter(Boolean)),
  });
  const measures = Object.entries(summary.measures).map(([id, m]) => ({ id, ...m }));
  const walls = medianWallByKey(scores, by);
  const rows = summary.rows
    .filter((r) => r.key !== NOT_RECORDED)
    .map((r) => ({
      label: r.key, passed: r.firstTry.passed, total: r.firstTry.of,
      rate: r.firstTry.percent === null ? null : r.firstTry.percent / 100,
      medianWallMs: walls.get(r.key) ?? null,
    }));
  const notRecorded = summary.rows.find((r) => r.key === NOT_RECORDED)?.tasks ?? 0;
  const trend = ids
    .map((id) => ({ milestoneId: id, rate: rateOf(scores.filter((s) => s.milestoneId === id)) }))
    .filter((t) => t.rate !== null);
  return { ok: true, measures, rows, notRecorded, trend, suggestion: suggestionText(summary.suggestion) };
}
