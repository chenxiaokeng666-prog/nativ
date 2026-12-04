import { spawn } from 'node:child_process';
import Anthropic from '@anthropic-ai/sdk';
import { computeActualCostUsd } from '../../core/telemetry.js';
import { resolveProviderKey } from '../../providers/anthropic-key.js';
import type { ClaudeStreamResult } from '../cli-config.js';
import { NATIVE_SYSTEM_PROMPT, nativeLimit, resolveNativeThinking } from '../native-engine.js';
import {
  NATIVE_TOOLS,
  ToolInputError,
  buildToolEnv,
  checkNativeBashCommand,
  clipToolOutput,
  requireString,
  resolveToolShell,
  runEditorCommand,
} from '../native-tools.js';
import { killProcessTree } from '../process-utils.js';
import { blockParts, type TranscriptPart } from '../transcript.js';
import {
  DEFAULT_NATIVE_ALLOWED_COMMANDS,
  DEFAULT_NATIVE_MAX_TURNS,
  DEFAULT_NATIVE_TOOL_TIMEOUT_MS,
  NATIVE_MAX_OUTPUT_TOKENS,
} from '../types.js';
import type { AgentLauncher, LaunchHandle, LaunchOutcome, LaunchReason, LaunchRequest } from './types.js';

type Message = Anthropic.Beta.Messages.BetaMessage;
type ToolUse = Anthropic.Beta.Messages.BetaToolUseBlock;
type ToolResult = Anthropic.Beta.Messages.BetaToolResultBlockParam;

/** The slice of the SDK client the loop uses, so tests pass a fake. */
export interface ClaudeApiClient {
  beta: { messages: { stream(body: any, options?: any): { finalMessage(): Promise<Message> } } };
}

export interface ClaudeApiDeps {
  createClient?: (secret: string) => ClaudeApiClient;
  resolveKey?: () => string | null;
  maxTurns?: number;
  toolTimeoutMs?: number;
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

export function createClaudeApiLauncher(deps: ClaudeApiDeps = {}): AgentLauncher {
  return { id: 'claude-api', start: (request) => startApi(request, deps) };
}

export const claudeApiLauncher: AgentLauncher = createClaudeApiLauncher();

function startApi(request: LaunchRequest, deps: ClaudeApiDeps): LaunchHandle {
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
  deps: ClaudeApiDeps,
  controller: AbortController,
  state: LoopState,
): Promise<LaunchOutcome> {
  // The Claude API provider has no default model (defaultModel is empty); a role must set one.
  const secret = (deps.resolveKey ?? (() => resolveProviderKey('claude-api')))();
  if (!secret) return outcome('auth', null);
  const client = deps.createClient ? deps.createClient(secret) : new Anthropic({ apiKey: secret });
  const model = request.model;
  if (!model) {
    request.onPart([['note', { text: 'No model set for the claude-api provider. Set the role model in settings.' }]]);
    return outcome('error', 1);
  }
  const efforts = request.effort ? [request.effort] : null;
  const thinking = resolveNativeThinking(null, efforts, request.effort);
  const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [{ role: 'user', content: request.prompt }];
  const totals: Totals = { inputTokens: 0, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0, costUsd: 0 };
  request.onPart([['prompt', { text: request.prompt }]]);

  for (let turn = 1; turn <= (deps.maxTurns ?? DEFAULT_NATIVE_MAX_TURNS); turn++) {
    const stream = client.beta.messages.stream(
      {
        model,
        max_tokens: NATIVE_MAX_OUTPUT_TOKENS,
        system: [{ type: 'text', text: NATIVE_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
        tools: NATIVE_TOOLS,
        messages,
        ...(thinking.effort ? { output_config: { effort: thinking.effort } } : {}),
      },
      { signal: controller.signal },
    );
    const message = await stream.finalMessage();
    reportTurn(request, message, model, turn, totals);
    if (message.stop_reason === 'refusal' || message.stop_reason === 'max_tokens') return outcome('error', 1);
    const toolUses = message.content.filter((b): b is ToolUse => b.type === 'tool_use');
    if (message.stop_reason !== 'pause_turn' && toolUses.length === 0) return outcome('done', 0);
    messages.push({ role: 'assistant', content: message.content });
    if (toolUses.length === 0) continue;
    messages.push({ role: 'user', content: await runTools(request, deps, toolUses, controller) });
    request.onStep();
    if (state.afterStep) throw new StopSignal();
  }
  return outcome('error', 1);
}

function reportTurn(request: LaunchRequest, message: Message, model: string, turn: number, totals: Totals): void {
  const usage = message.usage;
  const slice = {
    inputTokens: usage?.input_tokens ?? 0,
    outputTokens: usage?.output_tokens ?? 0,
    cacheCreationTokens: usage?.cache_creation_input_tokens ?? 0,
    cacheReadTokens: usage?.cache_read_input_tokens ?? 0,
  };
  const costUsd = computeActualCostUsd(message.model || model, slice);
  totals.inputTokens += slice.inputTokens;
  totals.outputTokens += slice.outputTokens;
  totals.cacheCreationTokens += slice.cacheCreationTokens;
  totals.cacheReadTokens += slice.cacheReadTokens;
  totals.costUsd += costUsd ?? 0;
  const parts: TranscriptPart[] = [
    ...blockParts(message.content),
    ['usage', { scope: 'turn', turn, model, stopReason: message.stop_reason, ...slice, costUsd }],
  ];
  request.onPart(parts);
  const summary: ClaudeStreamResult = {
    isError: false,
    apiErrorStatus: null,
    resultText: '',
    turns: turn,
    ...totals,
  };
  request.onUsage(summary);
}

async function runTools(
  request: LaunchRequest,
  deps: ClaudeApiDeps,
  toolUses: ToolUse[],
  controller: AbortController,
): Promise<ToolResult[]> {
  const results: ToolResult[] = [];
  for (const block of toolUses) {
    if (controller.signal.aborted) throw new StopSignal();
    const done = await runTool(request, deps, block);
    results.push(done);
    const output = typeof done.content === 'string' ? done.content : '';
    const fields = { id: block.id, name: block.name, isError: done.is_error === true, output };
    request.onPart([['tool_result', fields]]);
  }
  return results;
}

async function runTool(request: LaunchRequest, deps: ClaudeApiDeps, block: ToolUse): Promise<ToolResult> {
  const input = (block.input && typeof block.input === 'object' ? block.input : {}) as Record<string, unknown>;
  try {
    if (block.name === 'bash') return toolResult(block, await runBash(request, deps, input));
    if (block.name === 'str_replace_based_edit_tool') {
      return toolResult(block, runEditorCommand(request.cwd, request.cwd, input));
    }
    throw new ToolInputError(`Unknown tool '${block.name}'.`);
  } catch (err) {
    return { ...toolResult(block, err instanceof Error ? err.message : String(err)), is_error: true };
  }
}

function toolResult(block: ToolUse, content: string): ToolResult {
  return { type: 'tool_result', tool_use_id: block.id, content };
}

async function runBash(request: LaunchRequest, deps: ClaudeApiDeps, input: Record<string, unknown>): Promise<string> {
  const command = requireString(input, 'command').trim();
  const rejection = checkNativeBashCommand(command, new Set(DEFAULT_NATIVE_ALLOWED_COMMANDS));
  if (rejection) throw new ToolInputError(`Command rejected: ${rejection}`);
  const child = spawn(command, {
    cwd: request.cwd,
    shell: resolveToolShell(),
    detached: process.platform !== 'win32',
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: buildToolEnv(process.env, request.env),
  });
  let output = '';
  const capture = (chunk: Buffer) => {
    output = `${output}${chunk.toString()}`.slice(-1024 * 1024);
  };
  child.stdout?.on('data', capture);
  child.stderr?.on('data', capture);
  const timer = setTimeout(() => {
    if (child.pid) killProcessTree(child.pid, 'SIGKILL');
  }, deps.toolTimeoutMs ?? DEFAULT_NATIVE_TOOL_TIMEOUT_MS);
  timer.unref?.();
  const code = await new Promise<number | null>((resolve) => {
    child.on('error', () => resolve(null));
    child.on('close', resolve);
  });
  clearTimeout(timer);
  const body = clipToolOutput(output) || '(no output)';
  return code === 0 ? body : `${body}\n[exit code ${code ?? 'unknown'}]`;
}

function outcome(reason: LaunchReason, code: number | null, retryAfterMs: number | null = null): LaunchOutcome {
  return { code, reason, retryAfterMs, sessionId: null };
}

function failureOutcome(err: unknown, stopped: boolean): LaunchOutcome {
  if (stopped || err instanceof StopSignal) return outcome('stopped', null);
  const now = Date.now();
  const limit = nativeLimit(err, now);
  if (limit.limited) {
    const retryAfterMs = limit.resumeAt === null ? null : Math.max(0, limit.resumeAt - now);
    return outcome('limit', 1, retryAfterMs);
  }
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    return outcome('auth', 1);
  }
  return outcome('error', 1);
}
