// Share of the usage-limit window spent so far; see design/mission-control.md#usage-share.
import type { ActivityEvent } from '../activity/event-types.js';
import { foldScorecard, freshTokensBetween } from './fold.js';

const WINDOW_MS = 5 * 3600 * 1000;

export interface UsageWindow {
  windowStart: string | null;
  freshTokens: number;
  observedLimit: number | null;
  share: number | null;
  basis: 'observed' | 'not-measured';
  lastHitAt: string | null;
  resetsAt: string | null;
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

export function usageWindow(events: ActivityEvent[], now: Date): UsageWindow {
  const start = windowStartOf(events, now);
  const freshTokens = freshTokensBetween(events, start, now);
  const hits = events.filter((e) => e.kind === 'limit');
  const lastHitAt = hits.length === 0 ? null : hits[hits.length - 1].at;
  const before = foldScorecard(events, [], 'role').scorecard.limits.tokensBeforeHit;
  const observedLimit = before.length === 0 ? null : Math.max(...before.map((h) => h.fresh));
  if (!observedLimit) {
    return { windowStart: start.toISOString(), freshTokens, observedLimit: null,
      share: null, basis: 'not-measured', lastHitAt, resetsAt: null };
  }
  const resetsAt = new Date(start.getTime() + WINDOW_MS).toISOString();
  const share = Math.min(1, freshTokens / observedLimit);
  return { windowStart: start.toISOString(), freshTokens, observedLimit,
    share, basis: 'observed', lastHitAt, resetsAt };
}
