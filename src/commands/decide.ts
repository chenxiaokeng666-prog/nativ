import fs from 'node:fs';
import pc from 'picocolors';
import { decideStyleRule } from '../modules/contracts/index.js';
import { decideProposal, type DecideInput } from '../modules/app/index.js';
import { resolveMainRoot } from '../modules/state/index.js';
import { candidatesFile, loadLearnings } from '../modules/learning/index.js';

export type DecideOptions = Partial<Omit<DecideInput, 'kind' | 'id' | 'decision' | 'dir'>>;

/** Rejecting a suggested lesson remembers its fingerprint so the miner stays quiet for 90 days. */
export function settleCandidate(root: string, learningId: string, decision: string, now = Date.now()): void {
  if (decision !== 'reject') return;
  const learning = loadLearnings(root).learnings.find((l) => l.id === learningId);
  if (!learning?.candidateId) return;
  const file = candidatesFile(root);
  if (!fs.existsSync(file)) return;
  const store = JSON.parse(fs.readFileSync(file, 'utf8'));
  const cand = store.candidates.find((c: { id: string }) => c.id === learning.candidateId);
  if (!cand) return;
  cand.status = 'rejected';
  store.rejected[cand.fingerprint] = now;
  fs.writeFileSync(file, JSON.stringify(store, null, 2) + '\n');
}

/** CLI wrapper: prints what the app returns; the app checks the fields before the grant. */
export async function runDecide(
  kind: string, id: string, decision: string, options: DecideOptions = {}, targetDirArg?: string,
): Promise<void> {
  const out = decideProposal({ styleDecider: decideStyleRule, ...options, kind, id, decision, dir: targetDirArg });
  if (kind === 'lesson' && !out.failed) {
    settleCandidate(resolveMainRoot(targetDirArg), id, decision);
  }
  for (const line of out.lines) {
    if (line.err) console.error(pc.red(line.text));
    else console.log(pc.green(line.text));
  }
  if (out.failed) process.exitCode = 1;
}
