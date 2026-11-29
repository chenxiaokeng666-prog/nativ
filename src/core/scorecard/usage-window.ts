// Share of the usage-limit window spent so far; see design/mission-control.md#usage-share.
import type { ActivityEvent } from '../activity/event-types.js';
import { foldScorecard } from './fold.js';

const WINDOW_MS = 5 * 3600 * 1000;

export interface UsageWindow {
  windowStart: string | null;
  freshTokens: number;
  observedLimit: number | null;
  share: number | null;
  basis: 'observed' | 'not-measured';
  lastHitAt: string | null;
}

/** Latest limit resumeAt already in the past, else the last five hours. */
function windowStartOf(events: ActivityEvent[], now: Date): Date {
  let start = now.getTime() - WINDOW_MS;
  let best = 0;
  for (const e of events) {
    if (e.kind !== 'limit' || !e.data.resumeAt) continue;
    const at = Date.parse(e.data.resumeAt);
    if (Number.isNaN(at) || at > now.getTime() || at < best) continue;
    best = at;
    start = at;
  }
  return new Date(start);
}

/** Fresh tokens of one event: runner usage, or agent stop totals on lanes without usage. */
function freshOf(e: ActivityEvent, runnerLanes: Set<string>): number {
  if (e.kind === 'usage') return e.data.input + e.data.output + e.data.cacheCreation;
  if (e.kind !== 'agent' || e.data.phase !== 'stop' || !e.data.tokens) return 0;
  if (runnerLanes.has(e.lane.id)) return 0;
  const t = e.data.tokens;
  return t.input + t.output + t.cacheCreation;
}

function freshSince(events: ActivityEvent[], start: Date, now: Date): number {
  const runnerLanes = new Set(events.filter((e) => e.kind === 'usage').map((e) => e.lane.id));
  let total = 0;
  for (const e of events) {
    const at = Date.parse(e.at);
    if (at < start.getTime() || at > now.getTime()) continue;
    total += freshOf(e, runnerLanes);
  }
  return total;
}

export function usageWindow(events: ActivityEvent[], now: Date): UsageWindow {
  const start = windowStartOf(events, now);
  const freshTokens = freshSince(events, start, now);
  const hits = events.filter((e) => e.kind === 'limit');
  const lastHitAt = hits.length === 0 ? null : hits[hits.length - 1].at;
  const before = foldScorecard(events, [], 'role').scorecard.limits.tokensBeforeHit;
  const observedLimit = before.length === 0 ? null : Math.max(...before.map((h) => h.fresh));
  if (!observedLimit) {
    return { windowStart: start.toISOString(), freshTokens, observedLimit: null,
      share: null, basis: 'not-measured', lastHitAt };
  }
  const share = Math.min(1, freshTokens / observedLimit);
  return { windowStart: start.toISOString(), freshTokens, observedLimit,
    share, basis: 'observed', lastHitAt };
}
