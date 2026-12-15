import { mapToolName, type HookTool } from './tool-names.js';

export type HookDialect = 'claude' | 'gemini' | 'codex' | 'antigravity' | 'cursor' | 'opencode';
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
  | { kind: 'context'; text: string; event: HookEvent }
  | { kind: 'rewrite'; input: Record<string, unknown>; reason: string };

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

// Cursor's agent hooks (docs/provider-clis.md#cursor). beforeReadFile is judged like a Read tool call.
const CURSOR_EVENTS: Record<string, HookEvent> = {
  preToolUse: 'pre-tool',
  beforeReadFile: 'pre-tool',
  postToolUse: 'post-tool',
  sessionStart: 'session-start',
  beforeSubmitPrompt: 'pre-step',
  stop: 'stop',
  subagentStart: 'subagent-start',
  subagentStop: 'subagent-stop',
};

// OpenCode: nativ's generated plugin forwards its V1 tool hooks under their own names (docs/provider-clis.md#opencode).
const OPENCODE_EVENTS: Record<string, HookEvent> = {
  'tool.execute.before': 'pre-tool',
  'tool.execute.after': 'post-tool',
};

// Provider event name to the shared event, per dialect. Codex shares Claude's names.
const EVENT_MAPS: Record<string, Record<string, HookEvent>> = {
  claude: CLAUDE_EVENTS,
  gemini: GEMINI_EVENTS,
  codex: CLAUDE_EVENTS,
  antigravity: ANTIGRAVITY_EVENTS,
  cursor: CURSOR_EVENTS,
  opencode: OPENCODE_EVENTS,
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
  cursor: ['session-start', 'post-tool'],
  opencode: [],
};

// Read, search and list tools per CLI (docs/provider-clis.md). Codex has none.
const READ_TOOLS = new Set([
  'Read', 'Grep', 'Glob', 'NotebookRead',
  'read_file', 'read_many_files', 'glob', 'grep_search', 'list_directory',
  'view_file', 'list_dir', 'find_by_name',
  'read', 'grep',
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

/**
 * A payload from Cursor (or an agent that speaks its hook format, such as Warp's): it carries a
 * conversation id or a Cursor version, or a camel-case Cursor event name. Cursor also runs the hooks
 * in .claude/settings.json, so this is checked before any --cli flag a hook command carries.
 */
export function isCursorPayload(payload: unknown): boolean {
  if (!isRecord(payload)) return false;
  if (typeof payload.conversation_id === 'string' || typeof payload.cursor_version === 'string') return true;
  const name = text(payload.hook_event_name);
  return name in CURSOR_EVENTS && !(name in CLAUDE_EVENTS);
}

// Without --cli the payload's event name picks the dialect, else claude.
export function detectDialect(payload: unknown): HookDialect {
  if (!isRecord(payload)) return 'claude';
  if (isCursorPayload(payload)) return 'cursor';
  if (text(payload.hook_event_name) in OPENCODE_EVENTS) return 'opencode';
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

// Write tool input keys Cursor's docs do not name; every likely spelling becomes file_path (UNCONFIRMED).
const CURSOR_PATH_KEYS = ['file_path', 'path', 'target_file', 'filePath', 'file'];

function cursorToolInput(raw: unknown): Record<string, unknown> {
  let input: unknown = raw;
  // The docs show tool_input as an object for preToolUse and as a JSON string for MCP hooks.
  if (typeof raw === 'string') {
    try {
      input = JSON.parse(raw);
    } catch {
      input = {};
    }
  }
  const out = isRecord(input) ? { ...input } : {};
  const file = CURSOR_PATH_KEYS.map((k) => text(out[k])).find(Boolean);
  if (file) out.file_path = file;
  return out;
}

// Cursor names MCP tools MCP:<tool>; nativ's own become mcp__nativ__<tool>, the name the rules know.
function cursorToolName(raw: string): string {
  const mcp = /^MCP:(nativ_\w+)$/.exec(raw);
  return mcp ? `mcp__nativ__${mcp[1]}` : raw;
}

function normalizeCursor(payload: Record<string, unknown>): NormalizedHookInput | null {
  const name = text(payload.hook_event_name);
  const event = CURSOR_EVENTS[name];
  if (!event) return null;
  const read = name === 'beforeReadFile';
  const rawTool = read ? 'Read' : cursorToolName(text(payload.tool_name));
  const toolInput = read ? { file_path: text(payload.file_path) } : cursorToolInput(payload.tool_input);
  if (rawTool === 'Shell' && !text(toolInput.command) && text(payload.command)) toolInput.command = payload.command;
  const roots = Array.isArray(payload.workspace_roots) ? payload.workspace_roots.map(text).filter(Boolean) : [];
  return {
    event,
    tool: mapToolName('cursor', rawTool),
    rawTool,
    toolInput,
    cwd: text(payload.cwd) || text(toolInput.working_directory) || roots[0] || '',
    session: text(payload.conversation_id) || text(payload.session_id),
    toolUseId: text(payload.tool_use_id),
    agent: '',
    agentType: text(payload.subagent_type),
  };
}

// OpenCode names MCP tools <server>_<tool>; nativ's become mcp__nativ__<tool> (UNCONFIRMED naming).
function opencodeToolName(raw: string): string {
  const mcp = /^nativ_(nativ_\w+)$/.exec(raw);
  return mcp ? `mcp__nativ__${mcp[1]}` : raw;
}

function normalizeOpencode(payload: Record<string, unknown>): NormalizedHookInput | null {
  const event = OPENCODE_EVENTS[text(payload.hook_event_name)];
  if (!event) return null;
  const rawTool = opencodeToolName(text(payload.tool));
  const input = isRecord(payload.args) ? { ...payload.args } : {};
  if (text(input.filePath)) input.file_path = input.filePath;
  if (rawTool === 'apply_patch') {
    const paths = parsePatchPaths(text(input.patchText));
    input.paths = paths;
    if (paths.length > 0) input.file_path = paths[0];
  }
  return {
    event,
    tool: mapToolName('opencode', rawTool),
    rawTool,
    toolInput: input,
    cwd: text(input.workdir) || text(payload.directory),
    session: text(payload.sessionID),
    toolUseId: text(payload.callID),
    agent: '',
    agentType: text(payload.agent),
  };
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
  if (dialect === 'cursor') return normalizeCursor(payload);
  if (dialect === 'opencode') return normalizeOpencode(payload);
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
  if (dialect === 'cursor') return { permission: 'deny', user_message: reason, agent_message: reason };
  if (dialect === 'gemini' || dialect === 'antigravity') return { decision: 'deny', reason };
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  };
}

// Gemini and Codex have no ask, and Cursor does not enforce one on preToolUse: they get a deny with the reason.
function formatAsk(dialect: string, reason: string): object {
  if (dialect === 'antigravity') return { decision: 'ask', reason };
  if (dialect === 'gemini' || dialect === 'codex' || dialect === 'cursor') return formatDeny(dialect, reason);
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
  if (dialect === 'cursor') return { additional_context: body };
  const hookEventName = providerEventName(dialect, event);
  return { hookSpecificOutput: { hookEventName, additionalContext: body } };
}

// Returns the JSON line to print, or null when the CLI needs nothing printed.
export function formatHookAnswer(dialect: string, answer: HookAnswer): string | null {
  if (!isDialect(dialect)) return null;
  // OpenCode's plugin reads only the exit code and the reason on stderr.
  if (dialect === 'opencode') return null;
  if (answer.kind === 'rewrite') return formatRewrite(dialect, answer);
  if (answer.kind === 'allow') {
    if (dialect === 'cursor') return CURSOR_ALLOW;
    return dialect === 'antigravity' ? JSON.stringify({ decision: 'auto_approve' }) : null;
  }
  let out: object | null;
  if (answer.kind === 'deny') out = formatDeny(dialect, answer.reason);
  else if (answer.kind === 'ask') out = formatAsk(dialect, answer.reason);
  else out = formatContext(dialect, answer.event, answer.text);
  // Cursor blocks a permission hook whose output is not JSON, so it always gets an answer.
  if (!out && dialect === 'cursor' && answer.kind === 'context' && answer.event === 'pre-tool') return CURSOR_ALLOW;
  return out ? JSON.stringify(out) : null;
}

const CURSOR_ALLOW = JSON.stringify({ permission: 'allow' });

/**
 * A changed tool input. Only Claude Code takes one (updatedInput): it checks it against the tool's schema
 * and still applies deny and ask rules. Every other CLI gets a plain allow.
 */
function formatRewrite(dialect: HookDialect, answer: Extract<HookAnswer, { kind: 'rewrite' }>): string | null {
  if (dialect !== 'claude') return formatHookAnswer(dialect, { kind: 'allow' });
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'allow',
      permissionDecisionReason: answer.reason,
      updatedInput: answer.input,
    },
  });
}

/**
 * Exit code for the answer. Cursor treats 2 as "block", for its own hooks and for imported Claude ones;
 * nativ's OpenCode plugin throws on 2, which stops the tool call. OpenCode has no ask, so an ask blocks.
 */
export function hookExitCode(dialect: string, answer: HookAnswer): number {
  if (dialect !== 'cursor' && dialect !== 'opencode') return 0;
  return answer.kind === 'deny' || answer.kind === 'ask' ? 2 : 0;
}
