import pc from 'picocolors';
import { decideStyleRule } from '../modules/contracts/index.js';
import { decideProposal, type DecideInput } from '../modules/app/index.js';
import { runDecideChecks } from '../modules/governance/index.js';
import { resolveMainRoot } from '../modules/state/index.js';

export type DecideOptions = Partial<Omit<DecideInput, 'kind' | 'id' | 'decision' | 'dir'>>;

/** CLI wrapper: checks the fields before the grant is used, then prints what the app returns. */
export async function runDecide(
  kind: string, id: string, decision: string, options: DecideOptions = {}, targetDirArg?: string,
  // An injected grant key is a test seam the CLI never passes, so only it skips the checks.
  enforce: boolean = !options.grantKey,
): Promise<void> {
  if (enforce) {
    const root = resolveMainRoot(targetDirArg);
    const refusal = runDecideChecks({ root, kind, id, decision, ...options });
    if (refusal) {
      console.error(pc.red(`✖ ${refusal}`));
      process.exitCode = 1;
      return;
    }
  }
  const out = decideProposal({ styleDecider: decideStyleRule, ...options, kind, id, decision, dir: targetDirArg });
  for (const line of out.lines) {
    if (line.err) console.error(pc.red(line.text));
    else console.log(pc.green(line.text));
  }
  if (out.failed) process.exitCode = 1;
}
