import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOOK_TIMEOUT_SECONDS, cliString } from './types.js';
import { isObject } from './config-merger.js';
import type { DesiredClaudeConfig, HookKind, Json } from './config-merger.js';

/** The one hook key nativ owns in .agents/hooks.json. */
export const ANTIGRAVITY_HOOK_KEY = 'nativ';

// Antigravity tool names (docs/provider-clis.md): every shell and file write must reach the check.
const WRITE_MATCHER = 'run_command|write_file|write_to_file|replace_file_content|multi_replace_file_content';
const READ_MATCHER = 'view_file|grep_search|find_by_name|list_dir';
const CHECK_MATCHER = `${WRITE_MATCHER}|${READ_MATCHER}`;

/** First word of a hook command, without quotes. */
export function firstToken(command: string): string {
  const quoted = command.match(/^"((?:[^"\\]|\\.)*)"/);
  return quoted ? quoted[1] : command.split(/\s+/)[0];
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Antigravity and Cursor may run hooks without nativ on their PATH, so the command must start with an absolute path.
export function absoluteCli(cli: string): string {
  if (path.isAbsolute(firstToken(cli))) return cli;
  const self = path.resolve(__dirname, '..', '..', '..', 'bin', 'cli.js').replace(/\\/g, '/');
  const node = process.execPath.replace(/\\/g, '/');
  return cliString({ command: node, prefixArgs: [self], portable: false });
}

/** Builds the `nativ` hook entry. Antigravity timeouts are in seconds. */
export function antigravityHookEntry(desired: DesiredClaudeConfig): Json {
  const make = (kind: HookKind): Json => ({
    type: 'command',
    command: `${absoluteCli(desired.cli)} hook ${kind} --cli antigravity`,
    timeout: HOOK_TIMEOUT_SECONDS,
  });
  // Tool events take matcher groups; the others take a flat list.
  const grouped = (kind: HookKind, matcher: string): Json[] => [{ matcher, hooks: [make(kind)] }];
  return {
    enabled: true,
    SessionStart: [make('context')],
    PreToolUse: grouped('check', CHECK_MATCHER),
    PostToolUse: grouped('event', '.*'),
    PreInvocation: [make('inbox')],
    Stop: [make('inbox'), make('event')],
  };
}

/** Sets only the `nativ` key of a .agents/hooks.json object; other hook keys stay untouched. */
export function mergeAntigravityHooks(
  existing: Json,
  desired: DesiredClaudeConfig,
): { merged: Json; changes: string[] } {
  const wanted = antigravityHookEntry(desired);
  const current = existing[ANTIGRAVITY_HOOK_KEY];
  if (JSON.stringify(current) === JSON.stringify(wanted)) return { merged: existing, changes: [] };
  const merged: Json = { ...existing, [ANTIGRAVITY_HOOK_KEY]: wanted };
  return { merged, changes: [`${ANTIGRAVITY_HOOK_KEY} hooks`] };
}

/** True when the object holds only nativ's own hook entry for this command. */
export function onlyNativAntigravity(json: unknown, desired: DesiredClaudeConfig): boolean {
  if (!isObject(json)) return false;
  const keys = Object.keys(json);
  if (keys.length !== 1 || keys[0] !== ANTIGRAVITY_HOOK_KEY) return false;
  return JSON.stringify(json[ANTIGRAVITY_HOOK_KEY]) === JSON.stringify(antigravityHookEntry(desired));
}
