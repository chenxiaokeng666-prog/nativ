import path from 'node:path';
import pc from 'picocolors';
import { refuseHeadless } from '../modules/gate/index.js';
import { resolveMainRoot } from '../modules/state/index.js';
import { setSetting, type SettingChange } from '../modules/settings/index.js';

export interface SettingsSetOptions {
  json?: boolean;
  // Tests pass true to stand in for a terminal.
  interactive?: boolean;
}

function fail(message: string): void {
  console.error(pc.red(`✖ ${message}`));
  process.exitCode = 1;
}

// Owner only: refuses agents (NATIV_ROLE set) and any run without a terminal.
export function refuseNonOwner(command: string, interactive?: boolean): boolean {
  if (process.env.NATIV_ROLE) {
    fail(`${command} is for the owner; agents cannot change settings.`);
    return true;
  }
  if (interactive) return false;
  return refuseHeadless(command, 'Ask the owner to run it in a terminal.');
}

export function printChange(change: SettingChange, json?: boolean): void {
  if (json) {
    console.log(JSON.stringify(change, null, 2));
    return;
  }
  console.log(`${change.key}: ${JSON.stringify(change.oldValue)} -> ${JSON.stringify(change.newValue)}`);
}

export function runSettingsSet(
  key: string, value: string, targetDirArg?: string, options: SettingsSetOptions = {},
): SettingChange | undefined {
  if (refuseNonOwner('nativ settings set', options.interactive)) return undefined;
  const root = resolveMainRoot(path.resolve(targetDirArg || process.cwd()));
  try {
    const change = setSetting(root, key, value);
    printChange(change, options.json);
    return change;
  } catch (err) {
    fail((err as Error).message);
    return undefined;
  }
}
