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
import { familyOf } from '../../core/scorecard/benchmarks.js';
import { ROLES, type SettingsRole } from '../../core/settings/schema.js';
import type { ActivityFeed } from '../activity-feed.js';
import { HttpError } from '../http-utils.js';
import { readPlan } from '../plan-utils.js';

type AgentState = 'working' | 'checking' | 'waiting' | 'idle' | 'paused';
type Stats = { tasks: number; firstTryRate: number | null; costUsd: number | null; runs: number };

interface Card {
  key: string; role: string; taskId: string | null; runId: string | null;
  provider: string | null; model: string | null; effort: string | null;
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
    const recorded = e.lane.role ?? infos.get(e.lane.id)?.role;
    if (!recorded) continue;
    const role = recorded === 'main' ? 'pm' : recorded;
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

const LIVE = ['active', 'paused'];

// The main chat session shows even with no task; every other lane needs one.
function isLiveCard(lane: Lane): boolean {
  if (!LIVE.includes(lane.status)) return false;
  if (lane.kind === 'main') return true;
  return lane.role !== null && lane.task !== null;
}

// The main chat session is the project manager unless it started with another role.
function cardRole(lane: Lane): string {
  if (lane.kind === 'main' && (lane.role === null || lane.role === 'main')) return 'pm';
  return lane.role as string;
}

function isSettingsRole(role: string): role is SettingsRole {
  return (ROLES as readonly string[]).includes(role);
}

function liveCard(
  root: string,
  lane: Lane,
  settings: ReturnType<typeof loadSettings>,
  byRole: Map<string | null, ScorecardGroup>,
  runs: Map<string, number>,
): Card {
  const role = cardRole(lane);
  // Roles outside the settings list (qa-tester, backend) run on the worker setting.
  const setting = settings.roles[isSettingsRole(role) ? role : 'worker'];
  const recorded = lane.provider ?? familyOf(lane.model);
  const ownSession = lane.kind === 'main' && role === 'pm';
  return {
    key: lane.id,
    role,
    taskId: lane.task?.id ?? null,
    runId: lane.runId,
    provider: ownSession ? recorded : recorded ?? setting.provider,
    model: ownSession ? lane.model : lane.model ?? setting.model,
    effort: ownSession ? lane.effort ?? null : lane.effort ?? setting.effort,
    state: stateOf(lane),
    step: stepOf(root, lane.runId),
    doing: lane.last?.text ?? lane.task?.title ?? '',
    stats: statsOf(byRole.get(role), runs.get(role) ?? 0),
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
  const runs = runsByRole(events);
  const byRole = new Map<string | null, ScorecardGroup>();
  for (const g of folded.scorecard.groups) byRole.set(g.key.role ?? null, g);

  const live = feed.snapshot().lanes.filter(isLiveCard);
  const agents = live.map((lane) => liveCard(root, lane, settings, byRole, runs));
  const busy = new Set(agents.map((a) => a.role));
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
