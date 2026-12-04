import { mapToolName, type HookTool } from './tool-names.js';

export type HookDialect = 'claude' | 'gemini' | 'codex';
export type HookEvent =
  | 'pre-tool'
  | 'post-tool'
  | 'session-start'
  | 'pre-step'
  | 'stop'
  | 'subagent-start'
  | 'subagent-stop';

export interface NormalizedHookInput {
  event: HookEvent;
  tool: HookTool;
  rawTool: string;
  toolInput: Record<string, unknown>;
  cwd: string;
  session: string;
  agent: string;
  agentType: string;
}

export type HookAnswer =
  | { kind: 'allow' }
  | { kind: 'deny'; reason: string }
  | { kind: 'context'; text: string; event: HookEvent };

const CLAUDE_EVENTS: Record<string, HookEvent> = {
  PreToolUse: 'pre-tool',
  PostToolUse: 'post-tool',
  SessionStart: 'session-start',
  UserPromptSubmit: 'pre-step',
  Stop: 'stop',
  SubagentStart: 'subagent-start',
  SubagentStop: 'subagent-stop',
};

const GEMINI_EVENTS: Record<string, HookEvent> = {
  BeforeTool: 'pre-tool',
  AfterTool: 'post-tool',
  SessionStart: 'session-start',
  BeforeAgent: 'pre-step',
  AfterAgent: 'stop',
};

// Provider event name to the shared event, per dialect. Codex shares Claude's names.
const EVENT_MAPS: Record<string, Record<string, HookEvent>> = {
  claude: CLAUDE_EVENTS,
  gemini: GEMINI_EVENTS,
  codex: CLAUDE_EVENTS,
};

// Events a CLI accepts additionalContext on (docs/provider-clis.md).
const CONTEXT_EVENTS: Record<string, HookEvent[]> = {
  claude: [
    'session-start', 'subagent-start', 'pre-step', 'pre-tool',
    'post-tool', 'stop', 'subagent-stop',
  ],
  codex: ['session-start', 'subagent-start', 'pre-step', 'pre-tool', 'post-tool'],
  gemini: ['post-tool', 'pre-step', 'session-start'],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function providerEventName(dialect: string, event: HookEvent): string {
  const map = EVENT_MAPS[dialect];
  return Object.keys(map).find((name) => map[name] === event) ?? '';
}

export function isDialect(value: string): value is HookDialect {
  return value in EVENT_MAPS;
}

// Without --cli the payload's event name picks the dialect, else claude.
export function detectDialect(payload: unknown): HookDialect {
  if (!isRecord(payload)) return 'claude';
  const name = text(payload.hook_event_name);
  const geminiOnly = name in GEMINI_EVENTS && !(name in CLAUDE_EVENTS);
  return geminiOnly ? 'gemini' : 'claude';
}

// Codex patch text lists files on '*** Add/Update/Delete File: ' lines.
export function parsePatchPaths(patch: string): string[] {
  const paths: string[] = [];
  for (const line of patch.split(/\r?\n/)) {
    const match = /^\*\*\* (?:Add|Update|Delete) File: (.+)$/.exec(line);
    if (match) paths.push(match[1].trim());
  }
  return paths;
}

function readToolInput(dialect: string, rawTool: string, raw: unknown): Record<string, unknown> {
  const input = isRecord(raw) ? { ...raw } : {};
  if (dialect !== 'codex' || rawTool !== 'apply_patch') return input;
  const paths = parsePatchPaths(text(input.command));
  input.paths = paths;
  if (paths.length > 0) input.file_path = paths[0];
  return input;
}

// Returns null for a payload that is broken or from an event nativ does not handle.
export function normalizeHookInput(
  dialect: string,
  payload: unknown,
): NormalizedHookInput | null {
  const events = EVENT_MAPS[dialect];
  if (!events || !isRecord(payload)) return null;
  const event = events[text(payload.hook_event_name)];
  if (!event) return null;
  const rawTool = text(payload.tool_name);
  return {
    event,
    tool: mapToolName(dialect, rawTool),
    rawTool,
    toolInput: readToolInput(dialect, rawTool, payload.tool_input),
    cwd: text(payload.cwd),
    session: text(payload.session_id),
    agent: text(payload.agent_id),
    agentType: text(payload.agent_type),
  };
}

function formatDeny(dialect: string, reason: string): object {
  if (dialect === 'gemini') return { decision: 'deny', reason };
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  };
}

function formatContext(dialect: string, event: HookEvent, body: string): object | null {
  if (!CONTEXT_EVENTS[dialect]?.includes(event)) return null;
  const hookEventName = providerEventName(dialect, event);
  return { hookSpecificOutput: { hookEventName, additionalContext: body } };
}

// Returns the JSON line to print, or null when the CLI needs nothing printed.
export function formatHookAnswer(dialect: string, answer: HookAnswer): string | null {
  if (!isDialect(dialect) || answer.kind === 'allow') return null;
  const out =
    answer.kind === 'deny'
      ? formatDeny(dialect, answer.reason)
      : formatContext(dialect, answer.event, answer.text);
  return out ? JSON.stringify(out) : null;
}
