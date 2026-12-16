import { HOOK_TIMEOUT_SECONDS } from './types.js';
import { isObject, mergeHook } from './config-merger.js';
import type { DesiredClaudeConfig, Json, WantedHook } from './config-merger.js';

// Codex tool names (docs/provider-clis.md): patches and shell commands write files.
const WRITE_MATCHER = 'apply_patch|Bash';
const TOOL_MATCHER = `${WRITE_MATCHER}|mcp__nativ__.*`;
const SESSION_MATCHER = 'startup|resume|clear';

/** Every nativ hook for Codex CLI keyed by its event. Stop cannot add context, so no inbox there. */
export function codexHookGroups(desired: DesiredClaudeConfig): Record<string, WantedHook[]> {
  // Codex timeouts are in seconds.
  const make = (kind: WantedHook['kind'], matcher: string): WantedHook => ({
    kind,
    matcher,
    command: `${desired.cli} hook ${kind} --cli codex`,
    timeout: HOOK_TIMEOUT_SECONDS,
  });
  return {
    PreToolUse: [make('check', WRITE_MATCHER)],
    SessionStart: [make('context', SESSION_MATCHER)],
    UserPromptSubmit: [make('inbox', '*')],
    PostToolUse: [make('event', TOOL_MATCHER), make('inbox', TOOL_MATCHER)],
    Stop: [make('event', '*')],
  };
}

/** Adds or updates only nativ-owned entries in a .codex/hooks.json object. */
export function mergeCodexHooks(
  existing: Json,
  desired: DesiredClaudeConfig,
): { merged: Json; changes: string[] } {
  const merged: Json = { ...existing };
  const hooks: Json = isObject(merged.hooks) ? { ...merged.hooks } : {};
  const changes: string[] = [];
  for (const [event, wants] of Object.entries(codexHookGroups(desired))) {
    for (const want of wants) {
      const result = mergeHook(hooks[event], want.kind, want);
      hooks[event] = result.groups;
      if (result.changed) changes.push(`hooks.${event} (nativ hook ${want.kind})`);
    }
  }
  merged.hooks = hooks;
  return { merged, changes };
}

/** What to tell the owner after hooks were written: Codex ignores them until reviewed. */
export const CODEX_TRUST_NOTE =
  '.codex/hooks.json: Codex does not run these hooks until you trust them. ' +
  'Open Codex and run /hooks to review and trust them. ' +
  'Rewriting the hooks changes their hash, so trust is needed again after each change.';

/** What to tell the owner after nativ's MCP server was written: Codex skips an untrusted project's config. */
export const CODEX_MCP_TRUST_NOTE =
  '.codex/config.toml: Codex loads this project\'s MCP servers only after you trust the project. ' +
  'Open Codex in this folder and trust it when asked, or mark it trusted in ~/.codex/config.toml.';
