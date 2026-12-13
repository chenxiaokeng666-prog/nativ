import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildDesiredConfig, isObject, unionStrings } from './config-merger.js';
import type { Json } from './config-merger.js';
import type { CliInvocation } from './types.js';

export interface UserDenyPlan {
  file: string;
  /** Deny rules the user file lacks. */
  missing: string[];
  /** Set when the file cannot be merged safely; nothing is written. */
  error?: string;
}

export interface UserDenyResult extends UserDenyPlan {
  written: boolean;
}

/** The user-level Claude settings file, under the given home (tests pass a temp one). */
export function userSettingsPath(home: string = os.homedir()): string {
  return path.join(home, '.claude', 'settings.json');
}

type Loaded = { settings: Json } | { error: string };

function loadUserSettings(file: string): Loaded {
  if (!fs.existsSync(file)) return { settings: {} };
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    return { error: `${file} is not valid JSON (${(err as Error).message}); left untouched.` };
  }
  if (!isObject(parsed)) return { error: `${file} is not a JSON object; left untouched.` };
  if (parsed.permissions !== undefined && !isObject(parsed.permissions)) {
    return { error: `${file} has a permissions value that is not an object; left untouched.` };
  }
  return { settings: parsed };
}

/** Same deny list the project settings get, so the two cannot drift apart. */
export function userDenyRules(invocation: CliInvocation): string[] {
  return buildDesiredConfig(invocation).deny;
}

export function planUserDenyMirror(invocation: CliInvocation, home?: string): UserDenyPlan {
  const file = userSettingsPath(home);
  const loaded = loadUserSettings(file);
  if ('error' in loaded) return { file, missing: [], error: loaded.error };
  const permissions = isObject(loaded.settings.permissions) ? loaded.settings.permissions : {};
  const { added } = unionStrings(permissions.deny, userDenyRules(invocation));
  return { file, missing: added };
}

// Write to a sibling file then rename, so a crash never leaves half a settings file.
function writeAtomic(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

/**
 * Adds the missing deny rules to the user's settings. It writes only when the owner
 * said yes (`confirmed`); a malformed file is refused and never changed.
 */
export function applyUserDenyMirror(
  invocation: CliInvocation,
  options: { confirmed: boolean; home?: string },
): UserDenyResult {
  const plan = planUserDenyMirror(invocation, options.home);
  if (plan.error || !plan.missing.length || !options.confirmed) return { ...plan, written: false };
  const loaded = loadUserSettings(plan.file) as { settings: Json };
  const permissions: Json = isObject(loaded.settings.permissions) ? { ...loaded.settings.permissions } : {};
  permissions.deny = unionStrings(permissions.deny, plan.missing).list;
  const merged: Json = { ...loaded.settings, permissions };
  writeAtomic(plan.file, `${JSON.stringify(merged, null, 2)}\n`);
  return { ...plan, written: true };
}
