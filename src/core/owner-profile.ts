import fs from 'node:fs';
import path from 'node:path';
import { resolveState, statePath } from '../modules/state/index.js';

/** nativ · Owner decision profile, shadow mode: predictions are logged and compared, never acted on. */

export const MIN_SIMILAR = 5;

export type OwnerChoice = 'approve' | 'reject';

export interface OwnerItem {
  kind: string;
  /** Folder the item touches, e.g. src/core; 'none' when it names no files. */
  area: string;
  proposer: string;
}

export interface PastDecision extends OwnerItem { decision: OwnerChoice }
export interface OwnerPrediction { predicted: OwnerChoice; reason: string }

export type ShadowEntry =
  | { type: 'predict'; id: string; at: string; item: OwnerItem; prediction: OwnerPrediction | null }
  | { type: 'decide'; id: string; at: string; actual: OwnerChoice };

export interface OwnerAgreement { decided: number; matches: number; rate: number; noPrediction: number }

export function areaOf(files: string[] | undefined): string {
  const first = files?.[0];
  if (!first) return 'none';
  return path.posix.dirname(first.replace(/\\/g, '/'));
}

/** What the owner would decide, from past owner decisions on the same kind, area and proposer. */
export function predictDecision(item: OwnerItem, past: PastDecision[]): OwnerPrediction | null {
  const similar = past.filter(
    (p) => p.kind === item.kind && p.area === item.area && p.proposer === item.proposer,
  );
  if (similar.length < MIN_SIMILAR) return null;
  const approved = similar.filter((p) => p.decision === 'approve').length;
  const predicted: OwnerChoice = approved * 2 > similar.length ? 'approve' : 'reject';
  const count = predicted === 'approve' ? approved : similar.length - approved;
  const reason = `${count} of ${similar.length} past ${item.kind} decisions on ${item.area} `
    + `from ${item.proposer} were ${predicted === 'approve' ? 'approved' : 'rejected'}`;
  return { predicted, reason };
}

export function shadowLogPath(root: string): string {
  const changes = statePath(resolveState(root), 'planChanges');
  return path.join(path.dirname(changes), 'owner_shadow.jsonl');
}

/** Appends one line. A failed write is reported, never thrown: the log must not change handling. */
export function appendShadow(root: string, entry: ShadowEntry): void {
  const file = shadowLogPath(root);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${JSON.stringify(entry)}\n`);
  } catch (err) {
    console.error(`owner shadow log not written: ${(err as Error).message}`);
  }
}

export function readShadow(root: string): ShadowEntry[] {
  let raw: string;
  try {
    raw = fs.readFileSync(shadowLogPath(root), 'utf8');
  } catch {
    return [];
  }
  const entries: ShadowEntry[] = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      entries.push(JSON.parse(line) as ShadowEntry);
    } catch {
      continue;
    }
  }
  return entries;
}

/** Matches over decided predictions, plus items that got no prediction. */
export function ownerAgreement(entries: ShadowEntry[]): OwnerAgreement {
  const actual = new Map<string, OwnerChoice>();
  for (const e of entries) if (e.type === 'decide') actual.set(e.id, e.actual);
  let decided = 0;
  let matches = 0;
  let noPrediction = 0;
  for (const e of entries) {
    if (e.type !== 'predict') continue;
    if (!e.prediction) {
      noPrediction += 1;
      continue;
    }
    const got = actual.get(e.id);
    if (!got) continue;
    decided += 1;
    if (got === e.prediction.predicted) matches += 1;
  }
  return { decided, matches, rate: decided ? matches / decided : 0, noPrediction };
}

export function renderOwnerAgreement(a: OwnerAgreement): string {
  const pct = `${Math.round(a.rate * 100)}% (${a.matches} of ${a.decided} decided)`;
  const rate = a.decided ? pct : 'no decided predictions yet';
  return `Owner prediction (shadow): agreement ${rate}, ${a.noPrediction} with no prediction`;
}
