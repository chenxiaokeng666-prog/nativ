// .cursor/hooks.json: nativ's hooks for Cursor's agent (and agents that read Cursor's hook file, such as Warp's).
// Format (docs/provider-clis.md#cursor): { version: 1, hooks: { <event>: [{ command, matcher?, timeout? }] } }.
import { HOOK_TIMEOUT_SECONDS } from './types.js';
import { absoluteCli } from './antigravity-hooks.js';
import { isObject } from './config-merger.js';
import type { DesiredClaudeConfig, HookKind, Json } from './config-merger.js';

export const CURSOR_HOOKS_FILE = '.cursor/hooks.json';

// Cursor tool types (docs/provider-clis.md#cursor): every write, delete, read, shell, spawn, web and MCP call.
const CHECK_MATCHER = 'Write|Delete|Read|Grep|Shell|Task|WebFetch|WebSearch|MCP:.*';

export interface CursorHook { kind: HookKind; command: string; matcher?: string; timeout: number }

/** Every nativ hook for Cursor keyed by its event. Cursor may run hooks without nativ on its PATH. */
export function cursorHookGroups(desired: DesiredClaudeConfig): Record<string, CursorHook[]> {
  const cli = absoluteCli(desired.cli);
  const make = (kind: HookKind, matcher?: string): CursorHook => ({
    kind,
    command: `${cli} hook ${kind} --cli cursor`,
    ...(matcher ? { matcher } : {}),
    timeout: HOOK_TIMEOUT_SECONDS,
  });
  return {
    sessionStart: [make('context')],
    preToolUse: [make('check', CHECK_MATCHER)],
    // Files read outside a tool call (attachments) still pass the secret-file check.
    beforeReadFile: [make('check')],
    postToolUse: [make('event'), make('inbox')],
    subagentStart: [make('event')],
    subagentStop: [make('event')],
  };
}

const isNativEntry = (entry: unknown, kind: HookKind): boolean =>
  isObject(entry) && typeof entry.command === 'string'
  && new RegExp(`\\bhook ${kind} --cli cursor\\b`).test(entry.command) && /nativ|cli\.js/.test(entry.command);

function entryOf(hook: CursorHook): Json {
  const out: Json = { command: hook.command, timeout: hook.timeout };
  if (hook.matcher) out.matcher = hook.matcher;
  return out;
}

/** Adds or updates only nativ's entries in a .cursor/hooks.json object; other hooks and keys stay. */
export function mergeCursorHooks(existing: Json, desired: DesiredClaudeConfig): { merged: Json; changes: string[] } {
  const merged: Json = { ...existing, version: typeof existing.version === 'number' ? existing.version : 1 };
  const hooks: Json = isObject(merged.hooks) ? { ...merged.hooks } : {};
  const changes: string[] = [];
  if (existing.version === undefined) changes.push('version');
  for (const [event, wants] of Object.entries(cursorHookGroups(desired))) {
    const list: unknown[] = Array.isArray(hooks[event]) ? [...(hooks[event] as unknown[])] : [];
    for (const want of wants) {
      const next = entryOf(want);
      const at = list.findIndex((e) => isNativEntry(e, want.kind));
      if (at === -1) {
        list.push(next);
        changes.push(`hooks.${event} (nativ hook ${want.kind})`);
      } else if (JSON.stringify(list[at]) !== JSON.stringify({ ...(list[at] as Json), ...next })) {
        list[at] = { ...(list[at] as Json), ...next };
        changes.push(`hooks.${event} (nativ hook ${want.kind})`);
      }
    }
    hooks[event] = list;
  }
  merged.hooks = hooks;
  return { merged, changes };
}

/** True when the object holds only nativ's own entries for this command, so the file is nativ's. */
export function onlyNativCursor(json: unknown, desired: DesiredClaudeConfig): boolean {
  if (!isObject(json) || Object.keys(json).some((k) => k !== 'version' && k !== 'hooks')) return false;
  const wanted: Json = {};
  for (const [event, wants] of Object.entries(cursorHookGroups(desired))) wanted[event] = wants.map(entryOf);
  return JSON.stringify(json.hooks) === JSON.stringify(wanted);
}
