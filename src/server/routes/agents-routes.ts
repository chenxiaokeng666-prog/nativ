import fs from 'node:fs';
import type { ActivityEvent } from '../../core/activity/event-types.js';
import { readEvents } from '../../core/activity/event-log.js';
import type { Lane } from '../../core/activity/lanes.js';
import { scoreTasksOf } from '../../core/milestone-archive.js';
import { laneInfos } from '../../core/scorecard/attribution.js';
import { foldScorecard } from '../../core/scorecard/fold.js';
import { recordedDoers } from '../../core/scorecard/rollup.js';
import type { ScorecardGroup } from '../../core/scorecard/types.js';
import { readTranscript } from '../../runner/transcript-view.js';
import { transcriptFile } from '../../runner/transcript.js';
import { loadSettings } from '../../core/settings/load.js';
import { ROLES } from '../../core/settings/schema.js';
import type { ActivityFeed } from '../activity-feed.js';
import { HttpError } from '../http-utils.js';
import { readPlan } from '../plan-utils.js';

type AgentState = 'working' | 'checking' | 'waiting' | 'idle' | 'paused';
type Stats = { tasks: number; firstTryRate: number | null; costUsd: number | null; runs: number };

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

function statsOf(group: ScorecardGroup | undefined, runs: number): Stats {
  if (!group) return { tasks: 0, firstTryRate: null, costUsd: null, runs };
  const { percent } = group.firstTry;
  return {
    tasks: group.tasks,
    firstTryRate: percent === null ? null : percent / 100,
    costUsd: group.costUsd,
    runs,
  };
}

const FINISHED = new Set(['completed', 'failed', 'aborted']);

/** Finished agent runs per role: runner runs that ended, and chat agents that stopped. */
function runsByRole(events: ActivityEvent[]): Map<string, number> {
  const infos = laneInfos(events);
  const counts = new Map<string, number>();
  const seen = new Set<string>();
  for (const e of events) {
    const role = e.lane.role ?? infos.get(e.lane.id)?.role;
    if (!role) continue;
    const ended = e.kind === 'run' && FINISHED.has(e.data.status) && !seen.has(e.data.runId);
    const stopped = e.kind === 'agent' && e.data.phase === 'stop' && !e.lane.runId;
    if (!ended && !stopped) continue;
    if (e.kind === 'run') seen.add(e.data.runId);
    counts.set(role, (counts.get(role) ?? 0) + 1);
  }
  return counts;
}

/** Last step number in the run's transcript; null without a recorded transcript. */
function stepOf(root: string, runId: string | null): number | null {
  if (!runId) return null;
  const file = transcriptFile(root, runId);
  if (!fs.existsSync(file)) return null;
  const steps = readTranscript(file).events.map((e) => e.step);
  const last = Math.max(0, ...steps);
  return last > 0 ? last : null;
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
  const runs = runsByRole(events);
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
      step: stepOf(root, lane.runId),
      doing: lane.last?.text ?? lane.task!.title ?? '',
      stats: statsOf(byRole.get(lane.role), runs.get(lane.role as string) ?? 0),
    };
  });
  const busy = new Set(live.map((l) => l.role));
  for (const role of ROLES) {
    if (busy.has(role)) continue;
    const setting = settings.roles[role];
    agents.push({
      key: role, role, taskId: null, runId: null, provider: setting.provider,
      model: setting.model, effort: setting.effort, state: 'idle', step: null,
      doing: 'Idle', stats: statsOf(byRole.get(role), runs.get(role) ?? 0),
    });
  }
  return { ok: true, agents, notRecorded: folded.scorecard.notRecorded.count };
}
