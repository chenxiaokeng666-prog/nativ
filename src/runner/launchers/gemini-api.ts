import { computeActualCostUsd } from '../../core/telemetry.js';
import { resolveProviderKey } from '../../providers/anthropic-key.js';
import { postGeminiGenerate } from '../../providers/gemini.js';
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


interface GeminiPart {
  text?: string;
  thought?: boolean;
  functionCall?: { name: string; args?: Record<string, unknown> };
}

interface GeminiContent {
  role: 'user' | 'model';
  parts: Array<GeminiPart | Record<string, unknown>>;
}

interface GeminiBody {
  candidates?: Array<{ content?: { parts?: GeminiPart[] }; finishReason?: string }>;
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; cachedContentTokenCount?: number };
}

export interface GeminiApiDeps {
  fetch?: typeof fetch;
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

class HttpError extends Error {
  constructor(readonly status: number, readonly retryAfterMs: number | null) {
    super(`Gemini API answered ${status}.`);
  }
}

const OBJECT = 'OBJECT';
const STRING = 'STRING';

/** The native tools as Gemini function declarations. */
const FUNCTION_DECLARATIONS = [
  {
    name: 'bash',
    description: 'Run a shell command at the workspace root.',
    parameters: {
      type: OBJECT,
      properties: { command: { type: STRING }, restart: { type: 'BOOLEAN' } },
    },
  },
  {
    name: 'str_replace_based_edit_tool',
    description: 'View, create or edit files. command is view, create, str_replace or insert.',
    parameters: {
      type: OBJECT,
      required: ['command', 'path'],
      properties: {
        command: { type: STRING },
        path: { type: STRING },
        file_text: { type: STRING },
        old_str: { type: STRING },
        new_str: { type: STRING },
        insert_line: { type: 'INTEGER' },
        insert_text: { type: STRING },
        view_range: { type: 'ARRAY', items: { type: 'INTEGER' } },
      },
    },
  },
];

export function createGeminiApiLauncher(deps: GeminiApiDeps = {}): AgentLauncher {
  return { id: 'gemini-api', start: (request) => startApi(request, deps) };
}

export const geminiApiLauncher: AgentLauncher = createGeminiApiLauncher();

function startApi(request: LaunchRequest, deps: GeminiApiDeps): LaunchHandle {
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
  deps: GeminiApiDeps,
  controller: AbortController,
  state: LoopState,
): Promise<LaunchOutcome> {
  const secret = (deps.resolveKey ?? (() => resolveProviderKey('gemini-api')))();
  if (!secret) return outcome('auth', null);
  const model = request.model;
  if (!model) {
    request.onPart([['note', { text: 'No model set for the gemini-api provider. Set the role model in settings.' }]]);
    return outcome('error', 1);
  }
  const contents: GeminiContent[] = [{ role: 'user', parts: [{ text: request.prompt }] }];
  const totals: Totals = { inputTokens: 0, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0, costUsd: 0 };
  request.onPart([['prompt', { text: request.prompt }]]);

  for (let turn = 1; turn <= (deps.maxTurns ?? DEFAULT_NATIVE_MAX_TURNS); turn++) {
    const body = await generate(deps, secret, model, contents, controller);
    const candidate = body.candidates?.[0];
    const parts = candidate?.content?.parts ?? [];
    const calls = parts.filter((p) => p.functionCall);
    reportTurn(request, body, model, turn, totals, calls.length > 0);
    const finish = candidate?.finishReason;
    if (!candidate || finish === 'MAX_TOKENS' || finish === 'SAFETY') return outcome('error', 1);
    if (calls.length === 0) return outcome('done', 0);
    contents.push({ role: 'model', parts });
    const results = await runTools(request, deps, calls, turn, controller);
    const owner = ownerTexts(request, turn).map((text) => ({ text }));
    contents.push({ role: 'user', parts: [...results, ...owner] });
    request.onStep();
    if (state.afterStep) throw new StopSignal();
  }
  return outcome('error', 1);
}

async function generate(
  deps: GeminiApiDeps,
  secret: string,
  model: string,
  contents: GeminiContent[],
  controller: AbortController,
): Promise<GeminiBody> {
  const doFetch = deps.fetch ?? globalThis.fetch;
  const body = {
    systemInstruction: { parts: [{ text: NATIVE_SYSTEM_PROMPT }] },
    contents,
    tools: [{ functionDeclarations: FUNCTION_DECLARATIONS }],
    generationConfig: { maxOutputTokens: NATIVE_MAX_OUTPUT_TOKENS },
  };
  const res = await postGeminiGenerate(doFetch, secret, model, body, controller.signal);
  if (!res.ok) throw new HttpError(res.status, retryAfter(res));
  return (await res.json()) as GeminiBody;
}

function retryAfter(res: Response): number | null {
  const seconds = Number(res.headers.get('retry-after'));
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null;
}

function reportTurn(
  request: LaunchRequest,
  body: GeminiBody,
  model: string,
  turn: number,
  totals: Totals,
  hasCalls: boolean,
): void {
  const meta = body.usageMetadata;
  const slice = {
    inputTokens: meta?.promptTokenCount ?? 0,
    outputTokens: meta?.candidatesTokenCount ?? 0,
    cacheCreationTokens: 0,
    cacheReadTokens: meta?.cachedContentTokenCount ?? 0,
  };
  const costUsd = computeActualCostUsd(model, slice);
  totals.inputTokens += slice.inputTokens;
  totals.outputTokens += slice.outputTokens;
  totals.cacheReadTokens += slice.cacheReadTokens;
  totals.costUsd += costUsd ?? 0;
  const stopReason = hasCalls ? 'tool_use' : 'end_turn';
  const parts: TranscriptPart[] = [
    ...contentParts(body.candidates?.[0]?.content?.parts ?? [], turn),
    ['usage', { scope: 'turn', turn, model, stopReason, ...slice, costUsd }],
  ];
  request.onPart(parts);
  const summary: ClaudeStreamResult = { isError: false, apiErrorStatus: null, resultText: '', turns: turn, ...totals };
  request.onUsage(summary);
}

function callId(turn: number, index: number): string {
  return `gemini-${turn}-${index}`;
}

function contentParts(parts: GeminiPart[], turn: number): TranscriptPart[] {
  const out: TranscriptPart[] = [];
  parts.forEach((part, index) => {
    if (part.functionCall) {
      const { name, args } = part.functionCall;
      out.push(['tool_call', { id: callId(turn, index), name, input: args ?? {} }]);
    } else if (part.text?.trim()) {
      out.push([part.thought ? 'thinking' : 'assistant_text', { text: part.text }]);
    }
  });
  return out;
}

async function runTools(
  request: LaunchRequest,
  deps: GeminiApiDeps,
  calls: GeminiPart[],
  turn: number,
  controller: AbortController,
): Promise<Array<Record<string, unknown>>> {
  const responses: Array<Record<string, unknown>> = [];
  for (const [index, part] of calls.entries()) {
    if (controller.signal.aborted) throw new StopSignal();
    const { name, args } = part.functionCall!;
    const result = await runTool(request, deps, name, args ?? {});
    const key = result.isError ? 'error' : 'output';
    responses.push({ functionResponse: { name, response: { [key]: result.output } } });
    request.onPart([['tool_result', { id: callId(turn, index), name, ...result }]]);
  }
  return responses;
}

async function runTool(
  request: LaunchRequest,
  deps: GeminiApiDeps,
  name: string,
  input: Record<string, unknown>,
): Promise<{ isError: boolean; output: string }> {
  try {
    if (name === 'bash') return { isError: false, output: await runBash(request, deps, input) };
    if (name === 'str_replace_based_edit_tool') {
      return { isError: false, output: runEditorCommand(request.cwd, request.cwd, input) };
    }
    throw new ToolInputError(`Unknown tool '${name}'.`);
  } catch (err) {
    return { isError: true, output: err instanceof Error ? err.message : String(err) };
  }
}

function runBash(request: LaunchRequest, deps: GeminiApiDeps, input: Record<string, unknown>): Promise<string> {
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
  if (err instanceof HttpError && err.status === 429) return outcome('limit', 1, err.retryAfterMs);
  if (err instanceof HttpError && (err.status === 401 || err.status === 403)) return outcome('auth', 1);
  return outcome('error', 1);
}
