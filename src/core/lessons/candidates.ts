import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fingerprint, type FingerprintInput } from './fingerprint.js';

export const MAX_OPEN = 50;
export const MAX_EVIDENCE = 10;
const DAY = 86400000;
const EXPIRE_MS = 30 * DAY;
const REJECT_MS = 90 * DAY;

export interface Evidence {
  taskId: string;
  eventId: string;
}

export interface Candidate {
  id: string;
  fingerprint: string;
  kind: string;
  area: string;
  role: string;
  codes: string[];
  evidence: Evidence[];
  confidence: number;
  firstAt: string;
  lastAt: string;
  status: 'open' | 'drafted' | 'rejected' | 'expired';
  learningId?: string;
}

export interface CandidateStore {
  candidates: Candidate[];
  /** Rejected fingerprint to the time it was rejected (ms). */
  rejected: Record<string, number>;
}

export function loadCandidates(file: string): CandidateStore {
  if (!existsSync(file)) return { candidates: [], rejected: {} };
  return JSON.parse(readFileSync(file, 'utf-8')) as CandidateStore;
}

export function saveCandidates(file: string, store: CandidateStore): void {
  writeFileSync(file, JSON.stringify(store, null, 2) + '\n');
}

function isOpen(c: Candidate): boolean {
  return c.status === 'open';
}

function newCandidate(fp: string, sig: FingerprintInput, ev: Evidence, now: number): Candidate {
  const at = new Date(now).toISOString();
  return {
    id: `lc-${fp}`, fingerprint: fp, kind: sig.kind, area: sig.area ?? '', role: sig.role ?? '',
    codes: [...new Set<string>(sig.codes ?? [])].sort().slice(0, 5), evidence: [ev],
    confidence: 0, firstAt: at, lastAt: at, status: 'open',
  };
}

/** Adds one piece of evidence; a recently rejected fingerprint and a full store are skipped. */
export function addEvidence(
  store: CandidateStore, sig: FingerprintInput, ev: Evidence, now: number,
): CandidateStore {
  const fp = fingerprint(sig);
  const rejectedAt = store.rejected[fp];
  if (rejectedAt !== undefined && now - rejectedAt < REJECT_MS) return store;
  const rejected = { ...store.rejected };
  delete rejected[fp];
  const existing = store.candidates.find((c) => c.fingerprint === fp && isOpen(c));
  if (!existing) {
    if (store.candidates.filter(isOpen).length >= MAX_OPEN) return store;
    return { rejected, candidates: [...store.candidates, newCandidate(fp, sig, ev, now)] };
  }
  const evidence = [...existing.evidence, ev].slice(-MAX_EVIDENCE);
  const updated = { ...existing, evidence, lastAt: new Date(now).toISOString() };
  return { rejected, candidates: store.candidates.map((c) => (c === existing ? updated : c)) };
}

/** Marks the candidate rejected and remembers its fingerprint. */
export function rejectCandidate(store: CandidateStore, fp: string, now: number): CandidateStore {
  const candidates = store.candidates.map((c) =>
    c.fingerprint === fp && isOpen(c) ? { ...c, status: 'rejected' as const } : c);
  return { candidates, rejected: { ...store.rejected, [fp]: now } };
}

/** Open candidates with no new evidence for 30 days expire. */
export function expireCandidates(store: CandidateStore, now: number): CandidateStore {
  const candidates = store.candidates.map((c) =>
    isOpen(c) && now - Date.parse(c.lastAt) > EXPIRE_MS ? { ...c, status: 'expired' as const } : c);
  return { ...store, candidates };
}
