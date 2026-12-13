// Who did it (lane) and whose work it is (doer); see design/scorecard.md#attribution.
import type { ActivityEvent } from '../activity/event-types.js';
import { isNativRole } from '../activity/nativ-roles.js';
import { matchesTarget } from '../path-match.js';
import type { Doer, ScoreTask } from './types.js';

export interface LaneInfo {
  role: string | null;
  model: string | null;
  effort: string | null;
  /** Lane this helper lane inherited from, when it is not a nativ role. */
  parent?: string;
}

export interface Culprit {
  lane: string | null;
  role: string | null;
  model: string | null;
  taskId: string | null;
  late: boolean;
  unattributed: boolean;
}

function eventModels(e: ActivityEvent): string[] {
  const models: string[] = [];
  if (e.lane.model) models.push(e.lane.model);
  if (e.kind === 'usage' || e.kind === 'run') {
    if (e.data.model) models.push(e.data.model);
  }
  if (e.kind === 'agent' && e.data.models) models.push(...e.data.models);
  return models;
}

/** Role and model per lane id; several models give `mixed`, none gives null. */
export function laneInfos(events: ActivityEvent[]): Map<string, LaneInfo> {
  const roles = new Map<string, string>();
  const models = new Map<string, Set<string>>();
  for (const e of events) {
    if (e.lane.role) roles.set(e.lane.id, e.lane.role);
    const set = models.get(e.lane.id) ?? new Set<string>();
    for (const m of eventModels(e)) set.add(m);
    models.set(e.lane.id, set);
  }
  const efforts = new Map<string, Set<string>>();
  for (const e of events) {
    if (!e.lane.effort) continue;
    const set = efforts.get(e.lane.id) ?? new Set<string>();
    set.add(e.lane.effort);
    efforts.set(e.lane.id, set);
  }
  const infos = new Map<string, LaneInfo>();
  for (const [id, set] of models) {
    const model = set.size === 0 ? null : set.size === 1 ? [...set][0] : 'mixed';
    const eset = efforts.get(id);
    const effort = !eset ? null : eset.size === 1 ? [...eset][0] : 'mixed';
    infos.set(id, { role: roles.get(id) ?? null, model, effort });
  }
  inheritHelpers(events, infos);
  return infos;
}

/** Lane that spawned a helper: latest matching spawn event before it, else the session main. */
function spawnerOf(events: ActivityEvent[], helper: ActivityEvent): string | null {
  let found: string | null = null;
  for (const e of events) {
    if (e.at > helper.at) break;
    if (e.kind !== 'tool' || !e.data.spawn) continue;
    if (e.lane.session !== helper.lane.session || e.lane.id === helper.lane.id) continue;
    if (e.data.spawn.agentType === helper.lane.agentType) found = e.lane.id;
  }
  if (found) return found;
  return helper.lane.session ? `s:${helper.lane.session}` : null;
}

// A helper lane (not a nativ role) is scored as the lane that spawned it.
function inheritHelpers(events: ActivityEvent[], infos: Map<string, LaneInfo>): void {
  const seen = new Set<string>();
  for (const e of events) {
    if (!e.lane.agent || seen.has(e.lane.id)) continue;
    seen.add(e.lane.id);
    const own = infos.get(e.lane.id);
    if (!own || isNativRole(own.role)) continue;
    const parent = spawnerOf(events, e);
    const from = parent ? infos.get(parent) : undefined;
    if (!parent || !from) continue;
    const model = from.model ?? own.model;
    const effort = from.effort ?? own.effort;
    infos.set(e.lane.id, { role: from.role, model, effort, parent });
  }
}

const HOLD_VIA = new Set(['command', 'worktree', 'env']);

function isHolder(e: ActivityEvent, taskId: string): boolean {
  if (e.src !== 'hook' && e.src !== 'runner') return false;
  return e.task?.id === taskId && HOLD_VIA.has(e.task.via);
}

function isMainLane(id: string): boolean {
  return !id.includes('/') && !id.startsWith('run:') && !id.startsWith('cli:');
}

/**
 * Lane that last wrote a target file before `before`, else the last other lane holding the
 * task. The main session only gets the task by holding it when no other lane did.
 */
export function doerLane(
  events: ActivityEvent[],
  task: ScoreTask,
  before: string,
): string | null {
  let writer: string | null = null;
  let holder: string | null = null;
  let mainHolder: string | null = null;
  for (const e of events) {
    if (e.at > before) break;
    if (isHolder(e, task.id)) {
      if (isMainLane(e.lane.id)) mainHolder = e.lane.id;
      else holder = e.lane.id;
    }
    if (e.kind !== 'tool' || !e.data.path || e.data.outside) continue;
    const path = e.data.path;
    if (task.targetFiles.some((t) => matchesTarget(path, t))) writer = e.lane.id;
  }
  return writer ?? holder ?? mainHolder;
}

export function doerOf(lane: string | null, infos: Map<string, LaneInfo>): Doer {
  const info = lane ? infos.get(lane) : undefined;
  const doer: Doer = { role: info?.role ?? null, model: info?.model ?? null, lane };
  if (info) doer.effort = info.effort;
  return doer;
}

function liveSubagent(events: ActivityEvent[], at: string, session?: string): boolean {
  let live = 0;
  for (const e of events) {
    if (e.at > at) break;
    if (e.kind !== 'agent' || e.lane.session !== session) continue;
    live += e.data.phase === 'start' ? 1 : -1;
  }
  return live > 0;
}

function taskState(events: ActivityEvent[], taskId: string, at: string): boolean {
  let completed = false;
  for (const e of events) {
    if (e.at > at) break;
    if (e.kind !== 'task' || e.task?.id !== taskId) continue;
    completed = e.data.action === 'complete';
  }
  return completed;
}

function holderTask(
  events: ActivityEvent[],
  laneId: string,
  infos: Map<string, LaneInfo>,
): string | null {
  const own = events.find((e) => e.lane.id === laneId && e.task && HOLD_VIA.has(e.task.via));
  if (own?.task) return own.task.id;
  const parent = infos.get(laneId)?.parent;
  return parent ? holderTask(events, parent, infos) : null;
}

/** Violation culprit by the five rules, stopping at the first that applies. */
export function attributeViolation(
  events: ActivityEvent[],
  v: ActivityEvent,
  infos: Map<string, LaneInfo>,
): Culprit {
  let lane: string | null = null;
  let role: string | null = null;
  const useId = v.kind === 'violation' ? v.data.useId : undefined;
  const match = useId
    ? events.find((e) => e.kind === 'tool' && e.data.useId === useId)
    : undefined;
  if (v.lane.agent) lane = v.lane.id;
  else if (match) lane = match.lane.id;
  else if (v.lane.runId) lane = `run:${v.lane.runId}`;
  else if (liveSubagent(events, v.at, v.lane.session)) {
    return { lane: null, role: null, model: null, taskId: null, late: false, unattributed: true };
  } else {
    lane = v.lane.session ? `s:${v.lane.session}` : v.lane.id;
    role = v.lane.role ?? 'main';
  }
  const info = infos.get(lane) ?? infos.get(v.lane.id);
  const laneKey = match?.lane.id ?? v.lane.id;
  // The main session is charged to its own lane, never to a task it merely touched.
  const heldTask = role === 'main' ? null : holderTask(events, laneKey, infos);
  const taskId = v.task?.id ?? heldTask;
  const late = taskId ? taskState(events, taskId, v.at) : false;
  const model = info?.model ?? null;
  return { lane, role: role ?? info?.role ?? null, model, taskId, late, unattributed: false };
}
