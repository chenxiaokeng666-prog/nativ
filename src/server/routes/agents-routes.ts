import { readEvents } from '../../core/activity/event-log.js';
import type { Lane } from '../../core/activity/lanes.js';
import { scoreTasksOf } from '../../core/milestone-archive.js';
import { foldScorecard } from '../../core/scorecard/fold.js';
import { recordedDoers } from '../../core/scorecard/rollup.js';
import type { ScorecardGroup } from '../../core/scorecard/types.js';
import { loadSettings } from '../../core/settings/load.js';
import { ROLES } from '../../core/settings/schema.js';
import type { ActivityFeed } from '../activity-feed.js';
import { HttpError } from '../http-utils.js';
import { readPlan } from '../plan-utils.js';

type AgentState = 'working' | 'checking' | 'waiting' | 'idle' | 'paused';
type Stats = { tasks: number; firstTryRate: number | null; costUsd: number | null };

interface Card {
  key: string; role: string; taskId: string | null; runId: string | null;
  provider: string; model: string | null; effort: string | null;
  state: AgentState; step: number | null; doing: string; stats: Stats;
}

function stateOf(lane: Lane): AgentState {
  if (lane.status === 'paused') return 'paused';
  if (lane.status === 'failed') return 'waiting';
  return lane.role === 'verifier' ? 'checking' : 'working';
}

function statsOf(group: ScorecardGroup | undefined): Stats {
  if (!group) return { tasks: 0, firstTryRate: null, costUsd: null };
  const { percent } = group.firstTry;
  return {
    tasks: group.tasks,
    firstTryRate: percent === null ? null : percent / 100,
    costUsd: group.costUsd,
  };
}

/** GET /api/pipeline/agents: live runs plus idle roles; read-only. */
export function handleAgents(root: string, feed: ActivityFeed) {
  const plan = readPlan(root);
  if (!plan) throw new HttpError(500, 'PLAN_UNREADABLE', 'The master plan could not be read');
  const settings = loadSettings(root);
  const events = readEvents(root).events;
  const tasks = scoreTasksOf(plan);
  const { minRate, fewTasks } = settings.benchmarks;
  const folded = foldScorecard(events, tasks, 'role', recordedDoers(root), { minRate, fewTasks });
  const byRole = new Map<string | null, ScorecardGroup>();
  for (const g of folded.scorecard.groups) byRole.set(g.key.role ?? null, g);

  const live = feed.snapshot().lanes.filter(
    (l) => l.role !== null && l.task !== null && (l.status === 'active' || l.status === 'paused'),
  );
  const agents: Card[] = live.map((lane) => {
    const setting = settings.roles[lane.role as (typeof ROLES)[number]];
    return {
      key: lane.id,
      role: lane.role as string,
      taskId: lane.task!.id,
      runId: lane.runId,
      provider: setting?.provider ?? 'unknown',
      model: lane.model ?? setting?.model ?? null,
      effort: setting?.effort ?? null,
      state: stateOf(lane),
      step: null as number | null,
      doing: lane.last?.text ?? lane.task!.title ?? '',
      stats: statsOf(byRole.get(lane.role)),
    };
  });
  const busy = new Set(live.map((l) => l.role));
  for (const role of ROLES) {
    if (busy.has(role)) continue;
    const setting = settings.roles[role];
    agents.push({
      key: role, role, taskId: null, runId: null, provider: setting.provider,
      model: setting.model, effort: setting.effort, state: 'idle', step: null,
      doing: 'Idle', stats: statsOf(byRole.get(role)),
    });
  }
  return { ok: true, agents, notRecorded: folded.scorecard.notRecorded.count };
}
