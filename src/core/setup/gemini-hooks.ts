import { HOOK_TIMEOUT_SECONDS } from './types.js';
import { isObject, mergeHook } from './config-merger.js';
import type { DesiredClaudeConfig, Json, WantedHook } from './config-merger.js';

// Gemini tool names (docs/provider-clis.md): the ones that write files, run commands or reach the web.
const WRITE_MATCHER = 'write_file|replace|run_shell_command|web_fetch|google_web_search';
const READ_MATCHER = 'read_file|read_many_files|glob|grep_search|list_directory';
const CHECK_MATCHER = `${WRITE_MATCHER}|${READ_MATCHER}`;
const TOOL_MATCHER = `${WRITE_MATCHER}|mcp_nativ_.*`;
const SESSION_MATCHER = 'startup|resume|clear';

// Gemini timeouts are in milliseconds.
const TIMEOUT_MS = HOOK_TIMEOUT_SECONDS * 1000;

/** Every nativ hook for Gemini CLI keyed by its event. Inbox rides on AfterTool and BeforeAgent. */
export function geminiHookGroups(desired: DesiredClaudeConfig): Record<string, WantedHook[]> {
  const make = (kind: WantedHook['kind'], matcher: string): WantedHook => ({
    kind,
    matcher,
    command: `${desired.cli} hook ${kind} --cli gemini`,
    timeout: TIMEOUT_MS,
  });
  return {
    BeforeTool: [make('check', CHECK_MATCHER)],
    SessionStart: [make('context', SESSION_MATCHER)],
    BeforeAgent: [make('inbox', '*')],
    AfterTool: [make('event', TOOL_MATCHER), make('inbox', TOOL_MATCHER)],
    AfterAgent: [make('event', '*')],
  };
}

/** Adds or updates only nativ-owned entries in a .gemini/settings.json object. */
export function mergeGeminiSettings(
  existing: Json,
  desired: DesiredClaudeConfig,
): { merged: Json; changes: string[] } {
  const merged: Json = { ...existing };
  const hooks: Json = isObject(merged.hooks) ? { ...merged.hooks } : {};
  const changes: string[] = [];
  for (const [event, wants] of Object.entries(geminiHookGroups(desired))) {
    for (const want of wants) {
      const result = mergeHook(hooks[event], want.kind, want);
      hooks[event] = result.groups;
      if (result.changed) changes.push(`hooks.${event} (nativ hook ${want.kind})`);
    }
  }
  merged.hooks = hooks;
  return { merged, changes };
}
