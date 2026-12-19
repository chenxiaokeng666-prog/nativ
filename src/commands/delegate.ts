import path from 'node:path';
import pc from 'picocolors';
import { confirm } from '../modules/gate/index.js';
import { resolveMainRoot, resolvePerson } from '../modules/state/index.js';
import {
  DELEGATION_SCOPES, grantDelegation, readDelegation, revokeDelegation,
  type DelegationScope,
} from '../modules/governance/index.js';
import { refuseNonOwner } from './settings.js';

export interface DelegateOptions {
  // A duration (90m, 24h, 3d) or a date, as in `--until`.
  until?: string;
  scope?: string;
  yes?: boolean;
  json?: boolean;
  // Tests pass true to stand in for a terminal.
  interactive?: boolean;
}

function rootOf(targetDirArg?: string): string {
  return resolveMainRoot(path.resolve(targetDirArg || process.cwd()));
}

function fail(message: string): void {
  console.error(pc.red(`✖ ${message}`));
  process.exitCode = 1;
}

function parseScope(raw?: string): DelegationScope[] | undefined {
  if (!raw) return undefined;
  return raw.split(',').map((s) => s.trim()).filter(Boolean) as DelegationScope[];
}

export async function runDelegateGrant(
  targetDirArg?: string, options: DelegateOptions = {},
): Promise<void> {
  if (refuseNonOwner('nativ delegate grant', options.interactive)) return;
  const root = rootOf(targetDirArg);
  const scope = parseScope(options.scope);
  const label = (scope ?? DELEGATION_SCOPES).join(', ');
  const question = `\n  Let the PM decide on your behalf (${label})? [y/N] `;
  if (!options.yes && !(await confirm(question))) {
    console.log(pc.dim('  Nothing changed.\n'));
    return;
  }
  try {
    const record = grantDelegation(root, {
      by: resolvePerson(root) ?? 'owner', // nativ-allow-fallback
      until: options.until,
      scope,
    });
    if (options.json) console.log(JSON.stringify(record, null, 2));
    else console.log(`Delegation granted until ${record.until} (${record.scope.join(', ')})`);
  } catch (err) {
    fail((err as Error).message);
  }
}

export async function runDelegateRevoke(
  targetDirArg?: string, options: DelegateOptions = {},
): Promise<void> {
  if (refuseNonOwner('nativ delegate revoke', options.interactive)) return;
  const root = rootOf(targetDirArg);
  if (!options.yes && !(await confirm('\n  Revoke the delegation? [y/N] '))) {
    console.log(pc.dim('  Nothing changed.\n'));
    return;
  }
  const removed = revokeDelegation(root);
  console.log(removed ? 'Delegation revoked.' : 'No delegation to revoke.');
}

export function runDelegateStatus(targetDirArg?: string, options: DelegateOptions = {}): void {
  const record = readDelegation(rootOf(targetDirArg));
  const active = record !== null && new Date(record.until).getTime() > Date.now();
  if (options.json) {
    console.log(JSON.stringify({ active, delegation: active ? record : null }, null, 2));
    return;
  }
  if (!active) {
    console.log('no delegation');
    return;
  }
  console.log(`active until ${record.until} (${record.scope.join(', ')}), granted by ${record.by}`);
}
