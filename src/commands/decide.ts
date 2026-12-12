import pc from 'picocolors';
import { decideStyleRule } from '../modules/contracts/index.js';
import { placeCanaryAfterDecision } from '../modules/governance/index.js';
import { resolveMainRoot } from '../modules/state/index.js';
import { decideProposal, type DecideInput } from '../modules/app/index.js';

export type DecideOptions = Partial<Omit<DecideInput, 'kind' | 'id' | 'decision' | 'dir'>>;

/** CLI wrapper: prints what the app returns; the app checks the fields before the grant. */
export async function runDecide(
  kind: string, id: string, decision: string, options: DecideOptions = {}, targetDirArg?: string,
): Promise<void> {
  const out = decideProposal({ styleDecider: decideStyleRule, ...options, kind, id, decision, dir: targetDirArg });
  if (!out.failed && decision === 'approve') placeCanaryAfterDecision(resolveMainRoot(targetDirArg));
  for (const line of out.lines) {
    if (line.err) console.error(pc.red(line.text));
    else console.log(pc.green(line.text));
  }
  if (out.failed) process.exitCode = 1;
}
