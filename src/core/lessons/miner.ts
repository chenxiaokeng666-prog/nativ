import fs from 'node:fs';
import path from 'node:path';
import { resolveState, statePath } from '../../modules/state/index.js';
import {
  addEvidence, confidenceOf, expireCandidates, loadCandidates, saveCandidates, type CandidateStore,
} from './candidates.js';
import { areaOf, type FingerprintInput } from './fingerprint.js';

/** The event fields the miner reads; an activity event fits this shape. */
export interface ActivityEvent {
  at: string;
  kind: string;
  lane: { role?: string };
  task?: { id: string };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: Record<string, any>;
}

export interface MinerTask {
  id: string;
  targetFiles: string[];
}

/** The lesson signal of one event, or null when it teaches nothing. */
export function signalOf(ev: ActivityEvent, tasks: Map<string, string[]>): FingerprintInput | null {
  if (!ev.task) return null;
  const files = tasks.get(ev.task.id) ?? [];
  const base = { area: files[0] ? areaOf(files[0]) : '', role: ev.lane.role ?? '' };
  if (ev.kind === 'verify' && !ev.data.pass && !ev.data.skipped) {
    return { ...base, kind: 'verify', codes: ev.data.codes ?? [] };
  }
  if (ev.kind === 'task' && ev.data.action === 'escalate') {
    const type = ev.data.escalationType;
    return { ...base, kind: type ? `escalate:${type}` : 'escalate' };
  }
  if (ev.kind === 'finding') return { ...base, kind: `finding:${ev.data.kind}` };
  if (ev.kind === 'violation') return { ...base, kind: 'violation', codes: [ev.data.rule] };
  return null;
}

function eventId(ev: ActivityEvent): string {
  return `${ev.at}|${ev.kind}|${ev.task?.id ?? ''}`;
}

/** Folds events into the store; an event already counted as evidence is skipped. */
export function mineEvents(
  store: CandidateStore, events: ActivityEvent[], tasks: MinerTask[], now: number,
): CandidateStore {
  const files = new Map(tasks.map((t) => [t.id, t.targetFiles]));
  const seen = new Set(store.candidates.flatMap((c) => c.evidence.map((e) => e.eventId)));
  let next = store;
  for (const ev of events) {
    const sig = signalOf(ev, files);
    const id = eventId(ev);
    if (!sig || !ev.task || seen.has(id)) continue;
    seen.add(id);
    next = addEvidence(next, sig, { taskId: ev.task.id, eventId: id }, now);
  }
  return withConfidence(expireCandidates(next, now), now);
}

function withConfidence(store: CandidateStore, now: number): CandidateStore {
  const others = store.candidates;
  const candidates = store.candidates.map((c) =>
    c.status === 'open' ? { ...c, confidence: confidenceOf(c, now, { others }) } : c);
  return { ...store, candidates };
}

export function candidatesFile(root: string): string {
  return statePath(resolveState(root), 'lessonCandidates');
}

/** Mines the given events into the candidate store and saves it. */
export function mineLessons(
  root: string, tasks: MinerTask[], events: ActivityEvent[], now = Date.now(),
): CandidateStore {
  const file = candidatesFile(root);
  const store = mineEvents(loadCandidates(file), events, tasks, now);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  saveCandidates(file, store);
  return store;
}
