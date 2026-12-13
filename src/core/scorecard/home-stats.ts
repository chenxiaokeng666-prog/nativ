// Home tiles: spend over the last 7 local days and today's steps by provider.
import type { ActivityEvent } from '../activity/event-types.js';
import { laneInfos } from './attribution.js';
import { familyOf } from './benchmarks.js';
import { costSlices } from './fold.js';

export interface HomeStats {
  spend: {
    weekUsd: number | null;
    highestDay: { day: string; usd: number } | null;
    unpricedEvents: number;
    days: { day: string; usd: number | null }[];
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

interface DayTotal { events: number; priced: number; usd: number }

function emptyDays(now: Date): Map<string, DayTotal> {
  const days = new Map<string, DayTotal>();
  for (let back = 6; back >= 0; back--) {
    days.set(localDay(startOfDay(now, back)), { events: 0, priced: 0, usd: 0 });
  }
  return days;
}

// A day with events but no price is null; a day with no events is 0.
function dayUsd(t: DayTotal): number | null {
  if (t.events > 0 && t.priced === 0) return null;
  return t.usd;
}

function spendOf(events: ActivityEvent[], now: Date): HomeStats['spend'] {
  const from = startOfDay(now, 6).getTime();
  const totals = emptyDays(now);
  let unpricedEvents = 0;
  for (const slice of costSlices(events)) {
    const at = Date.parse(slice.at);
    if (Number.isNaN(at) || at < from || at > now.getTime()) continue;
    const total = totals.get(localDay(new Date(at)));
    if (!total) continue;
    total.events++;
    if (slice.costUsd === null) {
      unpricedEvents++;
      continue;
    }
    total.priced++;
    total.usd += slice.costUsd;
  }
  const days = [...totals].map(([day, t]) => ({ day, usd: dayUsd(t) }));
  const pricedDays = days.filter((d): d is { day: string; usd: number } => d.usd !== null);
  const anyPrice = [...totals.values()].some((t) => t.priced > 0);
  if (!anyPrice) return { weekUsd: null, highestDay: null, unpricedEvents, days };
  let highestDay = { day: '', usd: -1 };
  let weekUsd = 0;
  for (const d of pricedDays) {
    weekUsd += d.usd;
    if (d.usd > highestDay.usd) highestDay = d;
  }
  return { weekUsd, highestDay, unpricedEvents, days };
}

function engineByRun(events: ActivityEvent[]): Map<string, string> {
  const engines = new Map<string, string>();
  for (const e of events) {
    if (e.kind === 'run' && e.data.engine) engines.set(e.data.runId, e.data.engine);
  }
  return engines;
}

function modelsOf(e: ActivityEvent): string[] {
  const models: string[] = [];
  if (e.lane.model) models.push(e.lane.model);
  if ((e.kind === 'usage' || e.kind === 'run') && e.data.model) models.push(e.data.model);
  if (e.kind === 'agent' && e.data.models) models.push(...e.data.models);
  return models;
}

function modelsByLane(events: ActivityEvent[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const e of events) {
    const set = out.get(e.lane.id) ?? new Set<string>();
    for (const m of modelsOf(e)) set.add(m);
    out.set(e.lane.id, set);
  }
  return out;
}

/** The family of the models recorded for a lane, when they all agree. */
function familyOfModels(models: Iterable<string>): string | null {
  const families = new Set([...models].map((m) => familyOf(m)));
  if (families.size !== 1) return null;
  return [...families][0];
}

type Resolver = (e: ActivityEvent) => string | null;

// Engine of the run, then the lane's provider, then models recorded for the lane.
function providerResolver(events: ActivityEvent[]): Resolver {
  const engines = engineByRun(events);
  const models = modelsByLane(events);
  const infos = laneInfos(events);
  return (e) => {
    const engine = e.lane.runId ? familyOf(engines.get(e.lane.runId)) : null;
    if (engine) return engine;
    const own = familyOf(e.lane.provider);
    if (own) return own;
    const recorded = familyOfModels(models.get(e.lane.id) ?? []);
    if (recorded) return recorded;
    return familyOf(infos.get(e.lane.id)?.model);
  };
}

function mixOf(events: ActivityEvent[], now: Date): HomeStats['mix'] {
  const since = startOfDay(now, 0);
  const providerOf = providerResolver(events);
  const counts = new Map<string, number>();
  let notRecorded = 0;
  for (const e of events) {
    if (e.kind !== 'tool') continue;
    const at = Date.parse(e.at);
    if (Number.isNaN(at) || at < since.getTime() || at > now.getTime()) continue;
    const provider = providerOf(e);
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
