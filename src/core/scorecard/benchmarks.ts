// Benchmarks summary: a pure fold over task scores and settings.
import type { ModelPricing } from '../prices.js';
import { findModelPricing } from '../prices.js';
import { PROVIDER_FAMILIES, PROVIDER_FAMILY_OF, type ProviderFamily } from '../settings/provider-ids.js';
import type { TaskScore } from './types.js';

export type Verdict = 'On track' | 'Worth a look' | 'Not enough data';
export type MeasureName = 'firstTryRate' | 'fixAttempts' | 'minutesToVerified' | 'scopeViolations';
type By = 'model' | 'role';

export interface Measure {
  value: number | null;
  target: number;
  last: number | null;
  verdict: Verdict;
  /** Tasks that carry this measure, and how many are needed before a value shows. */
  checked: number;
  needed: number;
}

export interface BenchRow {
  key: string;
  tasks: number;
  firstTry: { passed: number; of: number; percent: number | null };
}

export interface Suggestion {
  role: string;
  from: string;
  to: string;
  savingsPercent: number | null;
}

export interface BenchmarksSummary {
  milestoneId: string | null;
  lastMilestoneId: string | null;
  measures: Record<MeasureName, Measure>;
  rows: BenchRow[];
  suggestion: Suggestion | null;
}

export interface BenchmarksInput {
  scores: TaskScore[];
  milestoneId: string | null;
  lastMilestoneId: string | null;
  settings: { minRate: number; targets: Record<string, number> };
  by: By;
  /** Minutes from task start to verified, by task id; start times are not in a score. */
  minutesByTask?: Record<string, number>;
  /** Known prices by model id; a missing id means unpriced. */
  prices?: Record<string, ModelPricing | undefined>;
}

export const NOT_RECORDED = 'Not recorded';
const NAMES: MeasureName[] = ['firstTryRate', 'fixAttempts', 'minutesToVerified', 'scopeViolations'];
const LOWER_IS_BETTER: MeasureName[] = ['fixAttempts', 'minutesToVerified', 'scopeViolations'];

const FAMILIES: readonly string[] = PROVIDER_FAMILIES;

/**
 * Family of a provider id, else of a model through the price file, else of a name that
 * starts with a family word. A model with none of these has no family (null).
 */
export function familyOf(name: string | null | undefined): ProviderFamily | null {
  if (!name) return null;
  const id = (PROVIDER_FAMILY_OF as Record<string, ProviderFamily>)[name.toLowerCase()];
  if (id) return id;
  const priced = findModelPricing(name)?.family;
  if (priced && FAMILIES.includes(priced)) return priced as ProviderFamily;
  const lead = name.toLowerCase().split('-')[0];
  return FAMILIES.includes(lead) ? (lead as ProviderFamily) : null;
}

/** Minutes from recorded start to completion; a task missing either time is left out. */
export function minutesByTask(
  records: { taskId: string; startedAt?: string; completedAt?: string }[],
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of records) {
    const start = Date.parse(r.startedAt ?? '');
    const end = Date.parse(r.completedAt ?? '');
    if (Number.isNaN(start) || Number.isNaN(end) || end < start) continue;
    out[r.taskId] = (end - start) / 60000;
  }
  return out;
}

interface PlanMilestone { id: string; tasks: { status: string }[] }

/** Newest milestone before the active one that is closed and has a checked task. */
export function lastClosedMilestone(
  milestones: PlanMilestone[],
  activeId: string | null,
  scores: TaskScore[],
): string | null {
  const at = milestones.findIndex((m) => m.id === activeId);
  for (let i = at - 1; i >= 0; i--) {
    const m = milestones[i];
    const closed = m.tasks.every((t) => t.status === 'completed' || t.status === 'dropped');
    const checked = scores.some((s) => s.milestoneId === m.id && s.firstTry !== null);
    if (closed && checked) return m.id;
  }
  return null;
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function scopeWrites(s: TaskScore): number {
  return Object.entries(s.violations)
    .filter(([rule]) => rule !== 'late')
    .reduce((sum, [, n]) => sum + n, 0);
}

function sample(name: MeasureName, tasks: TaskScore[], mins: Record<string, number>): TaskScore[] {
  if (name === 'firstTryRate') return tasks.filter((t) => t.firstTry !== null);
  if (name === 'fixAttempts') return tasks.filter((t) => t.attemptsToPass !== null);
  if (name === 'minutesToVerified') return tasks.filter((t) => t.taskId in mins);
  return tasks;
}

function rawValue(name: MeasureName, tasks: TaskScore[], mins: Record<string, number>): number | null {
  const used = sample(name, tasks, mins);
  if (name === 'firstTryRate') return mean(used.map((t) => (t.firstTry ? 1 : 0)));
  if (name === 'fixAttempts') return mean(used.map((t) => (t.attemptsToPass as number) - 1));
  if (name === 'minutesToVerified') return mean(used.map((t) => mins[t.taskId]));
  return used.length ? used.reduce((sum, t) => sum + scopeWrites(t), 0) : null;
}

function verdictOf(name: MeasureName, value: number | null, target: number, n: number, min: number): Verdict {
  if (value === null || n < min) return 'Not enough data';
  const ok = LOWER_IS_BETTER.includes(name) ? value <= target : value >= target;
  return ok ? 'On track' : 'Worth a look';
}

function inMilestone(scores: TaskScore[], id: string | null): TaskScore[] {
  return scores.filter((s) => s.milestoneId === id);
}

function measure(name: MeasureName, input: BenchmarksInput): Measure {
  const mins = input.minutesByTask ?? {};
  const target = input.settings.targets[name] ?? 0;
  const now = inMilestone(input.scores, input.milestoneId);
  const before = inMilestone(input.scores, input.lastMilestoneId);
  const value = rawValue(name, now, mins);
  const n = sample(name, now, mins).length;
  const needed = input.settings.minRate;
  return {
    value: n < needed ? null : value,
    target,
    last: rawValue(name, before, mins),
    verdict: verdictOf(name, value, target, n, needed),
    checked: n,
    needed,
  };
}

function rowKey(score: TaskScore, by: By): string {
  const { doer } = score;
  if (by === 'role') return doer.role ?? NOT_RECORDED;
  if (doer.model === null) return NOT_RECORDED;
  if (doer.model === 'mixed') return 'several models';
  const family = familyOf(doer.model);
  return family ? `${family} · ${doer.model}` : doer.model;
}

function buildRows(tasks: TaskScore[], by: By): BenchRow[] {
  const groups = new Map<string, TaskScore[]>();
  for (const t of tasks) {
    const key = rowKey(t, by);
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  const rows = [...groups].map(([key, list]) => {
    const known = list.filter((t) => t.firstTry !== null);
    const passed = known.filter((t) => t.firstTry).length;
    const percent = known.length ? Math.round((passed / known.length) * 100) : null;
    return { key, tasks: list.length, firstTry: { passed, of: known.length, percent } };
  });
  const named = rows.filter((r) => r.key !== NOT_RECORDED).sort((a, b) => a.key.localeCompare(b.key));
  return [...named, ...rows.filter((r) => r.key === NOT_RECORDED)];
}

function modelRate(tasks: TaskScore[]): { rate: number; of: number } | null {
  const known = tasks.filter((t) => t.firstTry !== null);
  if (known.length === 0) return null;
  return { rate: known.filter((t) => t.firstTry).length / known.length, of: known.length };
}

function pricePerM(p: ModelPricing): number {
  return p.inputPerM + p.outputPerM;
}

function savings(from: ModelPricing, to: ModelPricing): number | null {
  if (pricePerM(from) <= 0) return null;
  return Math.round((1 - pricePerM(to) / pricePerM(from)) * 100);
}

function cheaperMatch(input: BenchmarksInput, tasks: TaskScore[], role: string, from: string) {
  const prices = input.prices ?? {};
  const fromPrice = prices[from];
  const ofRole = tasks.filter((t) => t.doer.role === role);
  const base = modelRate(ofRole.filter((t) => t.doer.model === from));
  if (!base || !fromPrice) return null;
  const family = familyOf(from);
  const models = [...new Set(tasks.map((t) => t.doer.model))].filter((m): m is string => m !== null);
  for (const to of models.sort()) {
    const toPrice = prices[to];
    if (to === from || familyOf(to) !== family || !toPrice) continue;
    if (pricePerM(toPrice) >= pricePerM(fromPrice)) continue;
    const cand = modelRate(tasks.filter((t) => t.doer.model === to));
    if (!cand || cand.of < input.settings.minRate || cand.rate < base.rate) continue;
    return { role, from, to, savingsPercent: savings(fromPrice, toPrice) };
  }
  return null;
}

// One suggestion at most: a cheaper same-provider model that matched the role's model.
function suggest(input: BenchmarksInput, tasks: TaskScore[]): Suggestion | null {
  const roles = [...new Set(tasks.map((t) => t.doer.role))].filter((r): r is string => r !== null);
  for (const role of roles.sort()) {
    const used = tasks.filter((t) => t.doer.role === role).map((t) => t.doer.model);
    for (const from of [...new Set(used)].filter((m): m is string => m !== null).sort()) {
      const found = cheaperMatch(input, tasks, role, from);
      if (found) return found;
    }
  }
  return null;
}

export function summarizeBenchmarks(input: BenchmarksInput): BenchmarksSummary {
  const measures = {} as Record<MeasureName, Measure>;
  for (const name of NAMES) measures[name] = measure(name, input);
  const now = inMilestone(input.scores, input.milestoneId);
  return {
    milestoneId: input.milestoneId,
    lastMilestoneId: input.lastMilestoneId,
    measures,
    rows: buildRows(now, input.by),
    suggestion: suggest(input, now),
  };
}
