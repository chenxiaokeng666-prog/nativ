import { computeActualCostUsd } from '../../core/telemetry.js';
import { resolveProviderKey } from '../../providers/anthropic-key.js';
import { postOpenAiChat } from '../../providers/openai-api.js';
import type { ClaudeStreamResult } from '../cli-config.js';
import { NATIVE_SYSTEM_PROMPT } from '../native-engine.js';
import { runBashTool } from '../native-driver.js';
import { ToolInputError, resolveToolShell, runEditorCommand } from '../native-tools.js';
import { takeRunMessages } from '../inbox-bridge.js';
import type { TranscriptPart, TranscriptWriter } from '../transcript.js';
import {
  DEFAULT_NATIVE_ALLOWED_COMMANDS,
  DEFAULT_NATIVE_MAX_TURNS,
  DEFAULT_NATIVE_TOOL_TIMEOUT_MS,
  NATIVE_MAX_OUTPUT_TOKENS,
} from '../types.js';
import type { AgentLauncher, LaunchHandle, LaunchOutcome, LaunchReason, LaunchRequest } from './types.js';


export interface OpenAiApiDeps {
  fetch?: typeof fetch;
  resolveKey?: () => string | null;
  maxTurns?: number;
  toolTimeoutMs?: number;
}

interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}

interface ChatReply {
  model?: string;
  choices?: { finish_reason?: string; message?: { content?: string | null; tool_calls?: ToolCall[] } }[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    prompt_tokens_details?: { cached_tokens?: number };
  };
}

interface LoopState {
  stopped: boolean;
  afterStep: boolean;
}

interface Totals {
  inputTokens: number;
  outputTokens: number;
  cacheCreationTokens: number;
  cacheReadTokens: number;
  costUsd: number;
}

class StopSignal extends Error {}

/** An HTTP failure from the API, carrying what the outcome needs. */
class HttpError extends Error {
  constructor(readonly status: number, readonly retryAfterSeconds: number | null) {
    super(`OpenAI responded with HTTP ${status}.`);
  }
}

const OPENAI_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'bash',
      description: 'Run a shell command in the worktree.',
      parameters: {
        type: 'object',
        properties: { command: { type: 'string' } },
        required: ['command'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'str_replace_based_edit_tool',
      description: 'View, create, str_replace or insert in files inside the worktree.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', enum: ['view', 'create', 'str_replace', 'insert'] },
          path: { type: 'string' },
          file_text: { type: 'string' },
          old_str: { type: 'string' },
          new_str: { type: 'string' },
          insert_line: { type: 'integer' },
          view_range: { type: 'array', items: { type: 'integer' } },
        },
        required: ['command', 'path'],
      },
    },
  },
];

export function createOpenAiApiLauncher(deps: OpenAiApiDeps = {}): AgentLauncher {
  return { id: 'openai-api', start: (request) => startApi(request, deps) };
}

export const openAiApiLauncher: AgentLauncher = createOpenAiApiLauncher();

function startApi(request: LaunchRequest, deps: OpenAiApiDeps): LaunchHandle {
  const controller = new AbortController();
  const state: LoopState = { stopped: false, afterStep: false };
  const done = runLoop(request, deps, controller, state).catch((err) => failureOutcome(err, state.stopped));
  return {
    stop(options) {
      if (options?.afterStep) {
        state.afterStep = true;
        return;
      }
      state.stopped = true;
      controller.abort();
    },
    wait: () => done,
  };
}

async function runLoop(
  request: LaunchRequest,
  deps: OpenAiApiDeps,
  controller: AbortController,
  state: LoopState,
): Promise<LaunchOutcome> {
  const secret = (deps.resolveKey ?? (() => resolveProviderKey('openai-api')))();
  if (!secret) return outcome('auth', null);
  const model = request.model;
  if (!model) {
    request.onPart([['note', { text: 'No model set for the openai-api provider. Set the role model in settings.' }]]);
    return outcome('error', 1);
  }
  const messages: ChatMessage[] = [
    { role: 'system', content: NATIVE_SYSTEM_PROMPT },
    { role: 'user', content: request.prompt },
  ];
  const totals = { inputTokens: 0, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0, costUsd: 0 };
  request.onPart([['prompt', { text: request.prompt }]]);

  for (let turn = 1; turn <= (deps.maxTurns ?? DEFAULT_NATIVE_MAX_TURNS); turn++) {
    const body = {
      model,
      messages,
      tools: OPENAI_TOOLS,
      max_completion_tokens: NATIVE_MAX_OUTPUT_TOKENS,
      ...(request.effort ? { reasoning_effort: request.effort } : {}),
    };
    const reply = await callApi(deps, secret, body, controller.signal);
    const choice = reply.choices?.[0];
    const message = choice?.message;
    if (!message) return outcome('error', 1);
    reportTurn(request, reply, message, model, turn, totals, choice.finish_reason ?? null);
    if (choice.finish_reason === 'length' || choice.finish_reason === 'content_filter') return outcome('error', 1);
    const calls = message.tool_calls ?? [];
    if (calls.length === 0) return outcome('done', 0);
    messages.push({ role: 'assistant', content: message.content ?? null, tool_calls: calls });
    messages.push(...(await runTools(request, deps, calls, controller)));
    for (const content of ownerTexts(request, turn)) messages.push({ role: 'user', content });
    request.onStep();
    if (state.afterStep) throw new StopSignal();
  }
  return outcome('error', 1);
}

async function callApi(
  deps: OpenAiApiDeps,
  secret: string,
  body: unknown,
  signal: AbortSignal,
): Promise<ChatReply> {
  const doFetch = deps.fetch ?? globalThis.fetch;
  const res = await postOpenAiChat(doFetch, secret, body, signal);
  if (!res.ok) {
    const seconds = Number(res.headers.get('retry-after'));
    throw new HttpError(res.status, Number.isFinite(seconds) && seconds > 0 ? seconds : null);
  }
  return (await res.json()) as ChatReply;
}

function reportTurn(
  request: LaunchRequest,
  reply: ChatReply,
  message: { content?: string | null; tool_calls?: ToolCall[] },
  model: string,
  turn: number,
  totals: Totals,
  stopReason: string | null,
): void {
  const cached = reply.usage?.prompt_tokens_details?.cached_tokens ?? 0;
  const slice = {
    inputTokens: Math.max(0, (reply.usage?.prompt_tokens ?? 0) - cached),
    outputTokens: reply.usage?.completion_tokens ?? 0,
    cacheCreationTokens: 0,
    cacheReadTokens: cached,
  };
  const costUsd = computeActualCostUsd(reply.model || model, slice);
  totals.inputTokens += slice.inputTokens;
  totals.outputTokens += slice.outputTokens;
  totals.cacheReadTokens += slice.cacheReadTokens;
  totals.costUsd += costUsd ?? 0;
  const parts: TranscriptPart[] = [];
  if (message.content && message.content.trim()) parts.push(['assistant_text', { text: message.content }]);
  for (const call of message.tool_calls ?? []) {
    parts.push(['tool_call', { id: call.id, name: call.function.name, input: parseArgs(call.function.arguments) }]);
  }
  parts.push(['usage', { scope: 'turn', turn, model, stopReason, ...slice, costUsd }]);
  request.onPart(parts);
  const summary: ClaudeStreamResult = { isError: false, apiErrorStatus: null, resultText: '', turns: turn, ...totals };
  request.onUsage(summary);
}

function parseArgs(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    throw new ToolInputError('Tool arguments were not valid JSON.');
  }
}

async function runTools(
  request: LaunchRequest,
  deps: OpenAiApiDeps,
  calls: ToolCall[],
  controller: AbortController,
): Promise<ChatMessage[]> {
  const results: ChatMessage[] = [];
  for (const call of calls) {
    if (controller.signal.aborted) throw new StopSignal();
    const done = await runTool(request, deps, call);
    results.push({ role: 'tool', tool_call_id: call.id, content: done.output });
    const { isError, output } = done;
    request.onPart([['tool_result', { id: call.id, name: call.function.name, isError, output }]]);
  }
  return results;
}

async function runTool(
  request: LaunchRequest,
  deps: OpenAiApiDeps,
  call: ToolCall,
): Promise<{ output: string; isError: boolean }> {
  try {
    const input = parseArgs(call.function.arguments);
    if (call.function.name === 'bash') return { output: await runBash(request, deps, input), isError: false };
    if (call.function.name === 'str_replace_based_edit_tool') {
      return { output: runEditorCommand(request.cwd, request.cwd, input), isError: false };
    }
    throw new ToolInputError(`Unknown tool '${call.function.name}'.`);
  } catch (err) {
    return { output: err instanceof Error ? err.message : String(err), isError: true };
  }
}

function runBash(request: LaunchRequest, deps: OpenAiApiDeps, input: Record<string, unknown>): Promise<string> {
  return runBashTool(
    {
      cwd: request.cwd,
      env: request.env,
      allowed: new Set(DEFAULT_NATIVE_ALLOWED_COMMANDS),
      shell: resolveToolShell(),
      timeoutMs: deps.toolTimeoutMs ?? DEFAULT_NATIVE_TOOL_TIMEOUT_MS,
    },
    input,
  );
}

/** Owner messages queued for this run, logged to the transcript through onPart. */
function ownerTexts(request: LaunchRequest, step: number): string[] {
  const runId = request.env?.NATIV_RUN_ID;
  const root = request.env?.NATIV_PROJECT_ROOT;
  if (!runId || !root) return [];
  const sink = { write: (type: TranscriptPart[0], fields: TranscriptPart[1]) => request.onPart([[type, fields]]) };
  return takeRunMessages(root, runId, step, sink as unknown as TranscriptWriter);
}

function outcome(reason: LaunchReason, code: number | null, retryAfterMs: number | null = null): LaunchOutcome {
  return { code, reason, retryAfterMs, sessionId: null };
}

function failureOutcome(err: unknown, stopped: boolean): LaunchOutcome {
  if (stopped || err instanceof StopSignal) return outcome('stopped', null);
  if (err instanceof HttpError) {
    if (err.status === 429) {
      const wait = err.retryAfterSeconds === null ? null : err.retryAfterSeconds * 1000;
      return outcome('limit', 1, wait);
    }
    if (err.status === 401 || err.status === 403) return outcome('auth', 1);
  }
  return outcome('error', 1);
}
