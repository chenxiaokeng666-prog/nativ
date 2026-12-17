import path from 'node:path';
import pc from 'picocolors';
import { resolveMainRoot } from '../core/root-resolver.js';
import { resolveEscalation, settleEscalation } from '../modules/governance/index.js';
import { consumeGrant, credentialStoreKey, type KeyProvider } from '../modules/guards/index.js';
import { resolveState, statePath } from '../modules/state/index.js';

export interface EscalationResolveOptions {
  notes?: string;
  release?: boolean;
  json?: boolean;
}

export interface EscalationSettleOptions {
  notes?: string;
  to?: string;
  release?: boolean;
  json?: boolean;
  keyProvider?: KeyProvider;
  args?: string;
}

function argsAfterSettle(): string {
  const argv = process.argv.slice(2);
  return argv.slice(argv.indexOf('settle') + 1).join(' ');
}

/** The PM settles a stage-pm escalation; needs a grant minted by the hook. */
export async function runEscalationSettle(
  escalationId: string, targetDirArg?: string, options: EscalationSettleOptions = {},
) {
  const root = resolveMainRoot(path.resolve(targetDirArg || process.cwd()));
  const fail = (message: string) => {
    console.error(pc.red(`✖ ${message}`));
    process.exitCode = 1;
  };
  if (options.to !== undefined && options.to !== 'architect') return fail('--to takes only architect.');
  const verdict = consumeGrant({
    dir: statePath(resolveState(root), 'grants'), verb: 'escalation settle',
    args: options.args ?? argsAfterSettle(), keyProvider: options.keyProvider ?? credentialStoreKey,
  });
  if (!verdict.ok) return fail(verdict.reason);
  const result = settleEscalation(root, {
    escalationId, notes: options.notes, to: options.to as 'architect' | undefined, release: options.release,
  });
  if (!result.ok) return fail(result.message);
  if (options.json) return console.log(JSON.stringify(result, null, 2));
  const what = options.to ? `Passed ${escalationId} to the architect` : `Settled ${escalationId}`;
  const extra = result.released ? ` and released ${result.escalation.taskId}` : '';
  console.log(pc.green(`\n✔ ${what}${extra}\n`));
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
