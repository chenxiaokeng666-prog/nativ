// Compares a group's last N tasks with the N before them; see easy-adoption design 14.
import type { ScorecardGroup, TaskScore } from './types.js';

export interface TrendWindow {
  tasks: number;
  firstTryPercent: number | null;
}

export interface ScorecardTrend {
  recent: TrendWindow;
  previous: TrendWindow;
  delta: number | null;
  fewTasks: boolean;
}

function startOf(t: TaskScore): string {
  return t.attempts[0]?.at ?? '';
}

function windowOf(tasks: TaskScore[]): TrendWindow {
  const scored = tasks.filter((t) => t.firstTry !== null);
  if (scored.length === 0) return { tasks: tasks.length, firstTryPercent: null };
  const passed = scored.filter((t) => t.firstTry).length;
  return { tasks: tasks.length, firstTryPercent: Math.round((passed / scored.length) * 100) };
}

export function scorecardTrend(
  tasks: TaskScore[],
  key: ScorecardGroup['key'],
  n: number,
  fewTasks: number,
): ScorecardTrend {
  const mine = tasks
    .filter((t) => t.doer.role === key.role && t.doer.model === key.model)
    .sort((a, b) => startOf(a).localeCompare(startOf(b)));
  const recent = windowOf(mine.slice(Math.max(0, mine.length - n)));
  const previous = windowOf(mine.slice(Math.max(0, mine.length - 2 * n), Math.max(0, mine.length - n)));
  const delta = recent.firstTryPercent !== null && previous.firstTryPercent !== null
    ? recent.firstTryPercent - previous.firstTryPercent
    : null;
  return { recent, previous, delta, fewTasks: recent.tasks < fewTasks || previous.tasks < fewTasks };
}
