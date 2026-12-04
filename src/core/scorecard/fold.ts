// Pure fold from events and tasks to scores; see design/scorecard.md#measures.
import type { ActivityEvent } from '../activity/event-types.js';
import { computeActualCostUsd } from '../telemetry.js';
import { attributeViolation, doerLane, doerOf, laneInfos, type LaneInfo } from './attribution.js';
import type {
  AttemptClass, FoldResult, ScoreTask, Scorecard, ScorecardBy, ScorecardGroup, TaskScore,
  TokenTotals,
  Doer,
} from './types.js';

import { SETTINGS_DEFAULTS } from '../settings/schema.js';

export interface Thresholds {
  minRate: number;
  fewTasks: number;
}

export const DEFAULT_THRESHOLDS: Thresholds = {
  minRate: SETTINGS_DEFAULTS.benchmarks.minRate,
  fewTasks: SETTINGS_DEFAULTS.benchmarks.fewTasks,
};
const MIN_SHAPE_LINES = 20;
const WINDOW_MS = 5 * 3600 * 1000;

type Verify = Extract<ActivityEvent, { kind: 'verify' }>;
interface Slice { at: string; lane: string; model: string | null; tokens: TokenTotals; costUsd: number | null }

const emptyTokens = (): TokenTotals => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, fresh: 0 });

function addTokens(into: TokenTotals, t: TokenTotals): void {
  into.input += t.input;
  into.output += t.output;
  into.cacheRead += t.cacheRead;
  into.cacheWrite += t.cacheWrite;
  into.fresh += t.fresh;
}

function tokens(input: number, output: number, cacheRead: number, cacheWrite: number): TokenTotals {
  return { input, output, cacheRead, cacheWrite, fresh: input + output + cacheWrite };
}

function priced(model: string | null, t: TokenTotals): number | null {
  if (!model || model === 'mixed') return null;
  return computeActualCostUsd(model, {
    inputTokens: t.input, outputTokens: t.output,
    cacheCreationTokens: t.cacheWrite, cacheReadTokens: t.cacheRead,
  });
}

/** Usage events for runner lanes; agent stops for chat lanes that have no usage event. */
function costSlices(events: ActivityEvent[]): Slice[] {
  const runnerLanes = new Set(events.filter((e) => e.kind === 'usage').map((e) => e.lane.id));
  const out: Slice[] = [];
  for (const e of events) {
    if (e.kind === 'usage') {
      const d = e.data;
      const t = tokens(d.input, d.output, d.cacheRead, d.cacheCreation);
      out.push({ at: e.at, lane: e.lane.id, model: d.model, tokens: t, costUsd: d.costUsd ?? priced(d.model, t) });
    } else if (e.kind === 'agent' && e.data.phase === 'stop' && e.data.tokens) {
      if (runnerLanes.has(e.lane.id)) continue;
      const d = e.data.tokens;
      const t = tokens(d.input, d.output, d.cacheRead, d.cacheCreation);
      const models = e.data.models ?? [];
      const model = models.length === 1 ? models[0] : null;
      out.push({ at: e.at, lane: e.lane.id, model, tokens: t, costUsd: priced(model, t) });
    }
  }
  return out;
}

/** Fresh tokens (input + output + cache write) of events within [start, end]. */
export function freshTokensBetween(events: ActivityEvent[], start: Date, end: Date): number {
  let total = 0;
  for (const s of costSlices(events)) {
    const at = Date.parse(s.at);
    if (at < start.getTime() || at > end.getTime()) continue;
    total += s.tokens.fresh;
  }
  return total;
}

function linesOf(raw: unknown): { added: number; removed: number } | null {
  if (typeof raw === 'number') return { added: raw, removed: 0 };
  if (raw && typeof raw === 'object') {
    const r = raw as { added?: number; removed?: number };
    return { added: r.added ?? 0, removed: r.removed ?? 0 };
  }
  return null;
}

function classify(attempts: Verify[]): AttemptClass[] {
  return attempts.map((v, i) => {
    if (v.data.skipped) return 'skipped';
    if (v.data.pass) return 'pass';
    const cause = v.data.cause as string | undefined;
    if (cause === 'timeout' || cause === 'spawn') return 'gate';
    const next = attempts.slice(i + 1).find((n) => !n.data.skipped);
    const same = v.data.filesHash && next?.data.filesHash === v.data.filesHash;
    return next?.data.pass && same ? 'flake' : 'fail';
  });
}

function emptyScore(task: ScoreTask): TaskScore {
  return {
    taskId: task.id, milestoneId: task.milestoneId,
    doer: { role: null, model: null, lane: null }, attempts: [], firstTry: null,
    attemptsToPass: null, violations: { late: 0 }, tokens: emptyTokens(), costUsd: null,
    shape: { issues: 0, byKind: {} }, lines: null, findings: {}, fixedBy: [],
  };
}

function scoreAttempts(score: TaskScore, attempts: Verify[]): void {
  const classes = classify(attempts);
  score.attempts = attempts.map((v, i) => ({ at: v.at, pass: v.data.pass, class: classes[i] }));
  const charged = classes.filter((c) => c === 'pass' || c === 'fail');
  if (charged.length === 0) return;
  score.firstTry = charged[0] === 'pass';
  const firstPass = charged.indexOf('pass');
  score.attemptsToPass = firstPass < 0 ? null : firstPass + 1;
  const passing = attempts.find((v, i) => classes[i] === 'pass');
  if (!passing) return;
  score.shape = { issues: passing.data.shape?.issues ?? 0, byKind: { ...passing.data.shape?.byKind } };
  score.lines = linesOf(passing.data.lines);
}

interface TaskCtx { score: TaskScore; attempts: Verify[]; noCheck: boolean }

export type RecordedDoers = Record<string, Doer>;

function noDoer(d: Doer): boolean {
  return d.role === null && d.model === null;
}

function buildTasks(
  events: ActivityEvent[],
  tasks: ScoreTask[],
  infos: Map<string, LaneInfo>,
  recorded: RecordedDoers,
): Map<string, TaskCtx> {
  const out = new Map<string, TaskCtx>();
  for (const task of tasks) {
    const own = events.filter((e): e is Verify => e.kind === 'verify' && e.task?.id === task.id);
    const counted = own.filter((v) => !v.data.skipped);
    const score = emptyScore(task);
    scoreAttempts(score, own);
    const anchor = counted[0]?.at ?? '￿';
    score.doer = doerOf(doerLane(events, task, anchor), infos);
    const kept = recorded[task.id];
    if (noDoer(score.doer) && kept) score.doer = { ...kept };
    out.set(task.id, { score, attempts: counted, noCheck: own.length > 0 && counted.length === 0 });
  }
  return out;
}

/** Completed tasks with no events at all; they count toward no role or model. */
function notRecordedIds(events: ActivityEvent[], tasks: ScoreTask[], ctxs: Map<string, TaskCtx>, strict: boolean): string[] {
  const seen = new Set<string>();
  for (const e of events) if (e.task) seen.add(e.task.id);
  const noDoerIds = (t: ScoreTask) => {
    const score = ctxs.get(t.id)?.score;
    return strict && !!score && score.attempts.length > 0 && noDoer(score.doer);
  };
  return tasks.filter((t) => (t.completed && !seen.has(t.id)) || noDoerIds(t)).map((t) => t.id);
}

function laneTask(events: ActivityEvent[], laneId: string): string | null {
  return events.find((e) => e.lane.id === laneId && e.task)?.task?.id ?? null;
}

function applyCost(events: ActivityEvent[], ctxs: Map<string, TaskCtx>, slices: Slice[]): void {
  for (const s of slices) {
    const id = laneTask(events, s.lane);
    const score = id ? ctxs.get(id)?.score : undefined;
    if (!score) continue;
    addTokens(score.tokens, s.tokens);
    if (s.costUsd !== null) score.costUsd = (score.costUsd ?? 0) + s.costUsd;
  }
}

function applyFindings(events: ActivityEvent[], ctxs: Map<string, TaskCtx>): void {
  for (const e of events) {
    if (e.kind !== 'finding' || !e.task) continue;
    const score = ctxs.get(e.task.id)?.score;
    if (!score || e.lane.id === score.doer.lane) continue;
    const row = (score.findings[e.data.kind] ??= { high: 0, medium: 0, low: 0 });
    row[e.data.severity] += 1;
  }
}

function applyFixes(tasks: ScoreTask[], ctxs: Map<string, TaskCtx>): void {
  for (const t of tasks) {
    if (!t.fixes) continue;
    ctxs.get(t.fixes.taskId)?.score.fixedBy.push({ taskId: t.id, reason: t.fixes.reason });
  }
}

function groupKey(by: ScorecardBy, role: string | null, model: string | null): ScorecardGroup['key'] {
  const key: ScorecardGroup['key'] = {};
  if (by !== 'model') key.role = role ?? 'unknown';
  if (by !== 'role') key.model = model ?? 'unknown model';
  return key;
}

function newGroup(key: ScorecardGroup['key']): ScorecardGroup {
  return {
    key, tasks: 0, fewTasks: true, firstTry: { passed: 0, of: 0, percent: null },
    gate: 0, flake: 0, noCheck: 0, violations: { tasksWithAny: 0, byRule: {} },
    tokens: { fresh: 0, cacheRead: 0 }, costUsd: null,
    findings: { high: 0, medium: 0, low: 0 }, fixes: 0, shapePer100Lines: null,
    decisions: { made: 0, undone: 0 },
  };
}

class Groups {
  private map = new Map<string, ScorecardGroup>();
  constructor(private by: ScorecardBy) {}
  get(role: string | null, model: string | null): ScorecardGroup {
    const key = groupKey(this.by, role, model);
    const id = JSON.stringify(key);
    if (!this.map.has(id)) this.map.set(id, newGroup(key));
    return this.map.get(id) as ScorecardGroup;
  }
  all(): ScorecardGroup[] { return [...this.map.values()]; }
}

function foldTasks(groups: Groups, ctxs: Map<string, TaskCtx>, strict: boolean): Map<ScorecardGroup, { issues: number; lines: number }> {
  const shape = new Map<ScorecardGroup, { issues: number; lines: number }>();
  for (const { score, noCheck } of ctxs.values()) {
    if (score.attempts.length === 0 && score.doer.lane === null) continue;
    if (strict && noDoer(score.doer)) continue;
    const g = groups.get(score.doer.role, score.doer.model);
    g.tasks += 1;
    if (score.firstTry !== null) g.firstTry.of += 1;
    if (score.firstTry) g.firstTry.passed += 1;
    if (noCheck) g.noCheck += 1;
    for (const a of score.attempts) {
      if (a.class === 'gate') g.gate += 1;
      if (a.class === 'flake') g.flake += 1;
    }
    for (const kinds of Object.values(score.findings)) {
      g.findings.high += kinds.high;
      g.findings.medium += kinds.medium;
      g.findings.low += kinds.low;
    }
    g.fixes += score.fixedBy.length;
    const total = score.lines ? score.lines.added + score.lines.removed : 0;
    if (total < MIN_SHAPE_LINES) continue;
    const acc = shape.get(g) ?? { issues: 0, lines: 0 };
    acc.issues += score.shape.issues;
    acc.lines += total;
    shape.set(g, acc);
  }
  return shape;
}

function foldViolations(
  groups: Groups,
  events: ActivityEvent[],
  ctxs: Map<string, TaskCtx>,
  infos: Map<string, LaneInfo>,
): number {
  let unattributed = 0;
  const seen = new Set<string>();
  for (const e of events) {
    if (e.kind !== 'violation') continue;
    const c = attributeViolation(events, e, infos);
    if (c.unattributed) {
      unattributed += 1;
      continue;
    }
    const rule = e.data.rule;
    const score = c.taskId ? ctxs.get(c.taskId)?.score : undefined;
    if (score) {
      score.violations[rule] = (score.violations[rule] ?? 0) + 1;
      if (c.late) score.violations.late += 1;
    }
    const g = groups.get(c.role, c.model);
    g.violations.byRule[rule] = (g.violations.byRule[rule] ?? 0) + 1;
    const mark = `${JSON.stringify(g.key)}|${c.taskId ?? c.lane}`;
    if (seen.has(mark)) continue;
    seen.add(mark);
    g.violations.tasksWithAny += 1;
  }
  return unattributed;
}

function foldCost(groups: Groups, slices: Slice[], infos: Map<string, LaneInfo>): void {
  for (const s of slices) {
    const info = infos.get(s.lane);
    const g = groups.get(info?.role ?? null, info?.model ?? null);
    g.tokens.fresh += s.tokens.fresh;
    g.tokens.cacheRead += s.tokens.cacheRead;
    if (s.costUsd !== null) g.costUsd = (g.costUsd ?? 0) + s.costUsd;
  }
}

function foldDecisions(groups: Groups, events: ActivityEvent[]): void {
  const made = new Map<string, ScorecardGroup>();
  for (const e of events) {
    if (e.kind !== 'decision' || !e.data.deciderRole) continue;
    if (e.data.action === 'decide') {
      const g = groups.get(e.data.deciderRole, e.data.model ?? null);
      g.decisions.made += 1;
      made.set(`${e.data.kind}|${e.data.ref}`, g);
    } else if (e.data.action === 'undo') {
      const g = made.get(`${e.data.kind}|${e.data.ref}`);
      if (g) g.decisions.undone += 1;
    }
  }
}

function foldLimits(events: ActivityEvent[], slices: Slice[]): Scorecard['limits'] {
  const days = new Map<string, number>();
  const before: Array<{ at: string; fresh: number }> = [];
  for (const e of events) {
    if (e.kind !== 'limit') continue;
    const day = e.at.slice(0, 10);
    days.set(day, (days.get(day) ?? 0) + 1);
    if (!e.data.resumeAt) continue;
    const start = new Date(e.data.resumeAt).getTime() - WINDOW_MS;
    const fresh = slices
      .filter((s) => s.at <= e.at && new Date(s.at).getTime() >= start)
      .reduce((sum, s) => sum + s.tokens.fresh, 0);
    before.push({ at: e.at, fresh });
  }
  const hitsByDay = [...days].sort(([a], [b]) => a.localeCompare(b)).map(([day, hits]) => ({ day, hits }));
  return { hitsByDay, tokensBeforeHit: before };
}

function finishGroups(
  groups: ScorecardGroup[],
  shape: Map<ScorecardGroup, { issues: number; lines: number }>,
  limit: Thresholds,
): void {
  for (const g of groups) {
    g.fewTasks = g.tasks < limit.fewTasks;
    const f = g.firstTry;
    f.percent = f.of >= limit.minRate ? Math.round((f.passed / f.of) * 100) : null;
    const s = shape.get(g);
    if (s) g.shapePer100Lines = Math.round((s.issues / s.lines) * 1000) / 10;
  }
  groups.sort((a, b) => b.tasks - a.tasks || JSON.stringify(a.key).localeCompare(JSON.stringify(b.key)));
}

/** Folds events and plan tasks into per-task scores and grouped scorecard. Pure and deterministic. */
export function foldScorecard(
  rawEvents: ActivityEvent[],
  tasks: ScoreTask[],
  by: ScorecardBy = 'both',
  recorded?: RecordedDoers,
  thresholds: Thresholds = DEFAULT_THRESHOLDS,
): FoldResult {
  const events = rawEvents
    .map((e, i) => ({ e, i }))
    .sort((a, b) => a.e.at.localeCompare(b.e.at) || a.i - b.i)
    .map((x) => x.e);
  const infos = laneInfos(events);
  const slices = costSlices(events);
  const ctxs = buildTasks(events, tasks, infos, recorded ?? {});
  applyCost(events, ctxs, slices);
  applyFindings(events, ctxs);
  applyFixes(tasks, ctxs);
  const groups = new Groups(by);
  const shape = foldTasks(groups, ctxs, recorded !== undefined);
  const unattributed = foldViolations(groups, events, ctxs, infos);
  foldCost(groups, slices, infos);
  foldDecisions(groups, events);
  const missing = notRecordedIds(events, tasks, ctxs, recorded !== undefined);
  const list = groups.all();
  finishGroups(list, shape, thresholds);
  const scorecard: Scorecard = {
    by, groups: list, unattributedViolations: unattributed,
    notRecorded: { count: missing.length, taskIds: missing },
    limits: foldLimits(events, slices), notMeasured: ['main session tokens'],
  };
  return { scorecard, tasks: [...ctxs.values()].map((c) => c.score) };
}
