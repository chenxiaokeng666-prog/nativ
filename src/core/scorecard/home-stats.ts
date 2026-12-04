// Home tiles: spend over the last 7 local days and today's steps by provider.
import type { ActivityEvent } from '../activity/event-types.js';

export interface HomeStats {
  spend: {
    weekUsd: number | null;
    highestDay: { day: string; usd: number } | null;
    unpricedEvents: number;
  };
  mix: {
    since: string;
    providers: { provider: string; steps: number; share: number }[];
    notRecorded: number;
  };
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function localDay(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function startOfDay(now: Date, daysBack: number): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysBack);
}

function spendOf(events: ActivityEvent[], now: Date): HomeStats['spend'] {
  const from = startOfDay(now, 6).getTime();
  const perDay = new Map<string, number>();
  let unpricedEvents = 0;
  for (const e of events) {
    if (e.kind !== 'usage') continue;
    const at = Date.parse(e.at);
    if (Number.isNaN(at) || at < from || at > now.getTime()) continue;
    const cost = e.data.costUsd;
    if (typeof cost !== 'number') {
      unpricedEvents++;
      continue;
    }
    const day = localDay(new Date(at));
    perDay.set(day, (perDay.get(day) ?? 0) + cost);
  }
  if (perDay.size === 0) return { weekUsd: null, highestDay: null, unpricedEvents };
  let highestDay = { day: '', usd: -1 };
  let weekUsd = 0;
  for (const [day, usd] of perDay) {
    weekUsd += usd;
    if (usd > highestDay.usd) highestDay = { day, usd };
  }
  return { weekUsd, highestDay, unpricedEvents };
}

function engineByRun(events: ActivityEvent[]): Map<string, string> {
  const engines = new Map<string, string>();
  for (const e of events) {
    if (e.kind === 'run' && e.data.engine) engines.set(e.data.runId, e.data.engine);
  }
  return engines;
}

function mixOf(events: ActivityEvent[], now: Date): HomeStats['mix'] {
  const since = startOfDay(now, 0);
  const engines = engineByRun(events);
  const counts = new Map<string, number>();
  let notRecorded = 0;
  for (const e of events) {
    if (e.kind !== 'tool') continue;
    const at = Date.parse(e.at);
    if (Number.isNaN(at) || at < since.getTime() || at > now.getTime()) continue;
    const provider = e.lane.runId ? engines.get(e.lane.runId) : undefined;
    if (!provider) {
      notRecorded++;
      continue;
    }
    counts.set(provider, (counts.get(provider) ?? 0) + 1);
  }
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  const providers = [...counts.entries()]
    .map(([provider, steps]) => ({ provider, steps, share: steps / total }))
    .sort((a, b) => b.steps - a.steps || a.provider.localeCompare(b.provider));
  return { since: since.toISOString(), providers, notRecorded };
}

export function homeStats(events: ActivityEvent[], now: Date): HomeStats {
  return { spend: spendOf(events, now), mix: mixOf(events, now) };
}
