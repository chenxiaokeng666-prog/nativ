// Shadow routing: what the scorecard would pick next to the model used, and whether auto may use it.
import { loadSettings, roleForTask } from '../modules/settings/index.js';
import { resolveAgentId } from '../modules/plan/index.js';
import { loadPlan, resolveState, statePath, type MasterPlanTask } from '../modules/state/index.js';
import { scoreTasksOf } from '../modules/gate/index.js';
import {
  appendEvent, readEvents, foldScorecard, recordedDoers, suggestModels,
  type ActivityEvent, type SuggestAttempt,
} from '../modules/insights/index.js';

export interface ShadowRecord { taskId: string; role: string; model: string | null; pick: string | null }

export interface ProviderCatalog { models: { id: string; locked?: boolean }[]; locked: boolean }

export interface RoutingDeps {
  /** Scored attempts; replaces the scorecard fold. */
  attempts?: (root: string) => SuggestAttempt[];
  /** The configured provider's models; without it no pick is trusted, so none is used. */
  catalog?: (provider: string) => Promise<ProviderCatalog>;
}

export interface RoutingReport {
  withPick: number;
  samePick: number;
  /** Tasks whose pick differed from the model used. */
  differing: number;
  /** First-try passes of the picks' own recorded attempts; null when none were recorded. */
  wouldPass: { passed: number; of: number; percent: number } | null;
}

export function scoredAttempts(root: string): SuggestAttempt[] {
  const plan = loadPlan(statePath(resolveState(root), 'plan'));
  if (!plan) return [];
  const kinds = new Map(plan.milestones.flatMap((m) => m.tasks.map((t) => [t.id, t.verificationKind])));
  const { minRate, fewTasks } = loadSettings(root).benchmarks;
  const { tasks } = foldScorecard(
    readEvents(root).events, scoreTasksOf(plan), 'both', recordedDoers(root), { minRate, fewTasks },
  );
  return tasks.map((t) => ({
    role: t.doer.role === 'main' ? 'pm' : t.doer.role,
    model: t.doer.model,
    kind: kinds.get(t.taskId) ?? 'unspecified',
    firstTry: t.firstTry,
    costUsd: t.costUsd,
  }));
}

/** The model the scorecard would pick for this task's role and kind; null when it cannot say. */
export function pickFor(attempts: SuggestAttempt[], task: MasterPlanTask): string | null {
  if (!task.assignedSubagent) return null;
  const kind = task.verificationKind ?? 'unspecified';
  const rows = suggestModels(attempts, { role: task.assignedSubagent, kind });
  return rows[0]?.suggestion?.model ?? null;
}

function shadowOf(e: ActivityEvent): ShadowRecord | null {
  const data = e.data as unknown as Record<string, unknown>;
  if (e.kind !== 'task' || data.action !== 'routing_shadow') return null;
  return data as unknown as ShadowRecord & { action: string };
}

/** Records the pick once per task; the event type has no routing action, so it is cast. */
export function recordShadow(root: string, record: ShadowRecord): void {
  const seen = readEvents(root).events.some((e) => shadowOf(e)?.taskId === record.taskId);
  if (seen) return;
  const by = resolveAgentId();
  const event = {
    v: 1,
    at: new Date().toISOString(),
    src: 'cli',
    lane: { id: `cli:${by ?? 'terminal'}` },
    kind: 'task',
    data: { action: 'routing_shadow', ...record },
  };
  appendEvent(root, event as unknown as ActivityEvent);
}

/** The pick when it may replace `used`: known to the provider and not locked. */
export async function usablePick(
  root: string, task: MasterPlanTask, pick: string | null, deps: RoutingDeps = {},
): Promise<string | null> {
  if (!pick || !deps.catalog) return null;
  const provider = loadSettings(root).roles[roleForTask(task)].provider;
  const list = await deps.catalog(provider);
  if (list.locked) return null;
  const found = list.models.find((m) => m.id === pick);
  return found && !found.locked ? pick : null;
}

/** Records the shadow pick and, with routing.auto on, returns the pick instead of `used`. */
export async function routeModel(
  root: string, task: MasterPlanTask, used: string | null | undefined, deps: RoutingDeps = {},
): Promise<string | null | undefined> {
  const attempts = (deps.attempts ?? scoredAttempts)(root);
  const pick = pickFor(attempts, task);
  const role = task.assignedSubagent ?? 'unknown';
  recordShadow(root, { taskId: task.id, role, model: used ?? null, pick });
  if (!loadSettings(root).routing.auto) return used;
  const usable = await usablePick(root, task, pick, deps);
  return usable ?? used;
}

/** Counts the recorded picks and how the cheaper ones did first try in their own attempts. */
export function routingReport(events: ActivityEvent[], attempts: SuggestAttempt[]): RoutingReport {
  const latest = new Map<string, ShadowRecord>();
  for (const e of events) {
    const rec = shadowOf(e);
    if (rec) latest.set(rec.taskId, rec);
  }
  const picked = [...latest.values()].filter((r) => r.pick !== null);
  const others = picked.filter((r) => r.pick !== r.model);
  let passed = 0;
  let of = 0;
  for (const r of others) {
    const own = attempts.filter((a) => a.role === r.role && a.model === r.pick && a.firstTry !== null);
    of += own.length;
    passed += own.filter((a) => a.firstTry === true).length;
  }
  const wouldPass = of ? { passed, of, percent: Math.round((passed / of) * 100) } : null;
  return { withPick: picked.length, samePick: picked.length - others.length, differing: others.length, wouldPass };
}

export function renderRouting(report: RoutingReport): string {
  const lines = ['Routing (shadow: the scorecard pick next to the model used)'];
  lines.push(`  tasks with a pick: ${report.withPick}`);
  if (!report.withPick) return [...lines, '  not enough data'].join('\n');
  lines.push(`  pick equalled the model used: ${report.samePick} of ${report.withPick}`);
  const w = report.wouldPass;
  if (!report.differing) return lines.join('\n');
  const text = w ? `${w.percent}% (${w.passed} of ${w.of} attempts)` : 'not enough data';
  lines.push(`  cheaper pick would have passed first try, other ${report.differing}: ${text}`);
  return lines.join('\n');
}

export function routingText(root: string): string {
  return renderRouting(routingReport(readEvents(root).events, scoredAttempts(root)));
}
