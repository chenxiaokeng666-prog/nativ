import path from 'node:path';
import pc from 'picocolors';
import { resolveMainRoot } from '../core/root-resolver.js';
import { resolveEscalation } from '../core/architect-edits.js';

export interface EscalationResolveOptions {
  notes?: string;
  release?: boolean;
  json?: boolean;
}

export async function runEscalationResolve(
  escalationId: string, targetDirArg?: string, options: EscalationResolveOptions = {},
) {
  const root = resolveMainRoot(path.resolve(targetDirArg || process.cwd()));
  const result = resolveEscalation(root, { escalationId, notes: options.notes, release: options.release });
  if (!result.ok) {
    console.error(pc.red(`✖ ${result.message}`));
    process.exitCode = 1;
    return;
  }
  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  const extra = result.released ? ` and released ${result.escalation.taskId}` : '';
  console.log(pc.green(`\n✔ Resolved ${escalationId}${extra}`));
  console.log(pc.dim('  Recorded in the review digest; the owner can undo it.\n'));
}
