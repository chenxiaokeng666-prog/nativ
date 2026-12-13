// Wall-time split of one task from its attempt, wait and agent events.
import type { ActivityEvent } from '../activity/event-types.js';
import type { TaskTime } from './types.js';

function ms(at: string): number {
  return Date.parse(at);
}

function pairedMs(events: ActivityEvent[], key: (e: ActivityEvent) => string | null): number {
  const open = new Map<string, number>();
  let total = 0;
  for (const e of events) {
    const k = key(e);
    if (k === null) continue;
    const isOpen = k.endsWith('|open');
    const id = k.slice(0, k.lastIndexOf('|'));
    if (isOpen) {
      open.set(id, ms(e.at));
      continue;
    }
    const start = open.get(id);
    if (start === undefined) continue;
    total += Math.max(0, ms(e.at) - start);
    open.delete(id);
  }
  return total;
}

function verifyMs(events: ActivityEvent[]): number {
  return pairedMs(events, (e) =>
    e.kind === 'attempt' ? `attempt|${e.data.phase === 'start' ? 'open' : 'close'}` : null);
}

function waitMs(events: ActivityEvent[], what: 'question' | 'decision'): number {
  return pairedMs(events, (e) => {
    if (e.kind !== 'wait' || e.data.what !== what) return null;
    return `${e.data.ref}|${e.data.phase}`;
  });
}

function byRole(events: ActivityEvent[]): Record<string, number> {
  const out: Record<string, number> = {};
  const lanes = new Set(events.filter((e) => e.kind === 'agent').map((e) => e.lane.id));
  for (const lane of lanes) {
    const mine = events.filter((e) => e.lane.id === lane);
    const role = mine.find((e) => e.lane.role)?.lane.role ?? 'unknown';
    const total = pairedMs(mine, (e) =>
      e.kind === 'agent' ? `agent|${e.data.phase === 'start' ? 'open' : 'close'}` : null);
    if (total > 0) out[role] = (out[role] ?? 0) + total;
  }
  return out;
}

/** Time split for a task; null when it has no attempt, wait or agent events. */
export function taskTime(events: ActivityEvent[], taskId: string): TaskTime | null {
  const own = events.filter((e) => e.task?.id === taskId);
  const timed = own.some((e) => e.kind === 'attempt' || e.kind === 'wait' || e.kind === 'agent');
  if (!timed) return null;
  const stamps = own.map((e) => ms(e.at));
  const wallMs = Math.max(...stamps) - Math.min(...stamps);
  const verify = verifyMs(own);
  const waitPmMs = waitMs(own, 'question');
  const waitHumanMs = waitMs(own, 'decision');
  const activeMs = Math.max(0, wallMs - verify - waitPmMs - waitHumanMs);
  return { wallMs, activeMs, verifyMs: verify, waitPmMs, waitHumanMs, byRole: byRole(own) };
}

/** Median of a list; null when empty. */
export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}
