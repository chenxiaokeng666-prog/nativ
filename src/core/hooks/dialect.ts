import { mapToolName, type HookTool } from './tool-names.js';

export type HookDialect = 'claude' | 'gemini' | 'codex' | 'antigravity';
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
  toolUseId: string;
  agent: string;
  agentType: string;
}

export type HookAnswer =
  | { kind: 'allow' }
  | { kind: 'deny'; reason: string }
  | { kind: 'ask'; reason: string }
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

const ANTIGRAVITY_EVENTS: Record<string, HookEvent> = {
  PreToolUse: 'pre-tool',
  PostToolUse: 'post-tool',
  SessionStart: 'session-start',
  PreInvocation: 'pre-step',
  Stop: 'stop',
};

// Provider event name to the shared event, per dialect. Codex shares Claude's names.
const EVENT_MAPS: Record<string, Record<string, HookEvent>> = {
  claude: CLAUDE_EVENTS,
  gemini: GEMINI_EVENTS,
  codex: CLAUDE_EVENTS,
  antigravity: ANTIGRAVITY_EVENTS,
};

// Events a CLI accepts additionalContext on (docs/provider-clis.md).
const CONTEXT_EVENTS: Record<string, HookEvent[]> = {
  claude: [
    'session-start', 'subagent-start', 'pre-step', 'pre-tool',
    'post-tool', 'stop', 'subagent-stop',
  ],
  codex: ['session-start', 'subagent-start', 'pre-step', 'pre-tool', 'post-tool'],
  gemini: ['post-tool', 'pre-step', 'session-start'],
  antigravity: ['session-start', 'pre-step'],
};

// Read, search and list tools per CLI (docs/provider-clis.md). Codex has none.
const READ_TOOLS = new Set([
  'Read', 'Grep', 'Glob', 'NotebookRead',
  'read_file', 'read_many_files', 'glob', 'grep_search', 'list_directory',
  'view_file', 'list_dir', 'find_by_name',
]);

export function isReadTool(toolName: string): boolean {
  return READ_TOOLS.has(toolName);
}

const READ_PATH_KEYS = [
  'file_path', 'notebook_path', 'path', 'dir_path', 'directory', 'Path', 'AbsolutePath',
  'SearchPath', 'SearchDirectory', 'DirectoryPath', 'TargetFile',
];
const READ_PATTERN_KEYS = ['pattern', 'include', 'glob', 'Pattern', 'Includes'];

function strings(value: unknown): string[] {
  if (typeof value === 'string') return value.trim() ? [value] : [];
  return Array.isArray(value) ? value.flatMap(strings) : [];
}

/** Every path a read tool may touch: path fields, patterns, and a pattern under each base path. */
export function readTargets(toolInput: Record<string, unknown>): string[] {
  const bases = READ_PATH_KEYS.flatMap((k) => strings(toolInput[k]));
  const patterns = READ_PATTERN_KEYS.flatMap((k) => strings(toolInput[k]));
  const joined = bases.flatMap((b) => patterns.map((p) => `${b.replace(/[\\/]+$/, '')}/${p}`));
  return [...bases, ...patterns, ...joined, ...strings(toolInput.paths)];
}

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
  if (typeof payload.hookEventName === 'string') return 'antigravity';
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

// Antigravity args: CommandLine is the shell command, Path or TargetFile the file.
function readAntigravityInput(raw: unknown): Record<string, unknown> {
  const input = isRecord(raw) ? { ...raw } : {};
  const path = text(input.Path) || text(input.TargetFile);
  if (path) input.file_path = path;
  if (text(input.CommandLine)) input.command = input.CommandLine;
  return input;
}

function normalizeAntigravity(payload: Record<string, unknown>): NormalizedHookInput | null {
  const event = ANTIGRAVITY_EVENTS[text(payload.hookEventName)];
  if (!event) return null;
  const call = isRecord(payload.toolCall) ? payload.toolCall : {};
  const rawTool = text(call.name);
  return {
    event,
    tool: mapToolName('antigravity', rawTool),
    rawTool,
    toolInput: readAntigravityInput(call.args),
    cwd: text(payload.cwd),
    session: text(payload.conversationId),
    toolUseId: text(payload.toolUseId ?? call.id),
    agent: text(payload.agentId),
    agentType: text(payload.agentType),
  };
}

// Returns null for a payload that is broken or from an event nativ does not handle.
export function normalizeHookInput(
  dialect: string,
  payload: unknown,
): NormalizedHookInput | null {
  const events = EVENT_MAPS[dialect];
  if (!events || !isRecord(payload)) return null;
  if (dialect === 'antigravity') return normalizeAntigravity(payload);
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
    toolUseId: text(payload.tool_use_id),
    agent: text(payload.agent_id),
    agentType: text(payload.agent_type),
  };
}

function formatDeny(dialect: string, reason: string): object {
  if (dialect === 'gemini' || dialect === 'antigravity') return { decision: 'deny', reason };
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  };
}

// Gemini and Codex have no ask, so they get a deny that carries the reason.
function formatAsk(dialect: string, reason: string): object {
  if (dialect === 'antigravity') return { decision: 'ask', reason };
  if (dialect === 'gemini' || dialect === 'codex') return formatDeny(dialect, reason);
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'ask',
      permissionDecisionReason: reason,
    },
  };
}

function formatContext(dialect: string, event: HookEvent, body: string): object | null {
  if (!CONTEXT_EVENTS[dialect]?.includes(event)) return null;
  if (dialect === 'antigravity') return { injectSteps: [{ systemMessage: { systemMessage: body } }] };
  const hookEventName = providerEventName(dialect, event);
  return { hookSpecificOutput: { hookEventName, additionalContext: body } };
}

// Returns the JSON line to print, or null when the CLI needs nothing printed.
export function formatHookAnswer(dialect: string, answer: HookAnswer): string | null {
  if (!isDialect(dialect)) return null;
  if (answer.kind === 'allow') {
    return dialect === 'antigravity' ? JSON.stringify({ decision: 'auto_approve' }) : null;
  }
  let out: object | null;
  if (answer.kind === 'deny') out = formatDeny(dialect, answer.reason);
  else if (answer.kind === 'ask') out = formatAsk(dialect, answer.reason);
  else out = formatContext(dialect, answer.event, answer.text);
  return out ? JSON.stringify(out) : null;
}
