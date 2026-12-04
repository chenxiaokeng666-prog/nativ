import { spawn } from 'node:child_process';
import { buildRunnerEnv, type ClaudeStreamResult } from '../cli-config.js';
import { killProcessTree } from '../process-utils.js';
import type { TranscriptPart } from '../transcript.js';
import { detectLimit } from '../limit.js';
import type { AgentLauncher, LaunchHandle, LaunchOutcome, LaunchRequest } from './types.js';

const AUTH_PATTERN = /authentication required|not signed in|sign in required|unauthenticated/i;
const SAFE_ARG = /^[\w.:/@+-]+$/;
const DONE_STATE = /done|complete|success|finished/i;

/** A launch request that may resume a conversation and feed owner messages between turns. */
export interface AntigravityRequest extends LaunchRequest {
  conversationId?: string | null;
  /** Returns the next queued owner message, or null when none is waiting. */
  nextMessage?: () => string | null;
}

export interface AntigravityLine {
  parts: TranscriptPart[];
  conversationId: string | null;
  result: ClaudeStreamResult | null;
  turnEnded: boolean;
}

export interface LineSink {
  write(text: string, encoding?: BufferEncoding): unknown;
  end(): unknown;
}

export const userLine = (content: string): string =>
  `${JSON.stringify({ event: 'user', message: { content } })}\n`;

/** After a turn: send the next owner message as one user line, or close stdin to finish. */
export function finishTurn(stdin: LineSink | null | undefined, next: string | null): void {
  if (!stdin) return;
  if (next === null) stdin.end();
  else stdin.write(userLine(next), 'utf8');
}

/** The model id carries the effort as a suffix, unless it already ends with it. */
export function antigravityModel(model: string | null, effort: string | null): string | null {
  if (!model) return null;
  if (!effort || model.endsWith(`-${effort}`)) return model;
  return `${model}-${effort}`;
}

export function buildAntigravityArgs(request: AntigravityRequest): string[] {
  const args = ['--output-format', 'stream-json', '--input-format', 'stream-json'];
  const model = antigravityModel(request.model, request.effort);
  if (model) args.push('--model', model);
  if (request.conversationId) args.push('--conversation', request.conversationId);
  return args;
}

function quote(arg: string): string {
  return SAFE_ARG.test(arg) ? arg : `"${arg.replace(/"/g, '')}"`;
}

function stepParts(event: Record<string, unknown>, seen: Set<string>): TranscriptPart[] {
  const parts: TranscriptPart[] = [];
  const delta = event.text_delta;
  if (typeof delta === 'string' && delta) parts.push(['assistant_text', { text: delta }]);
  const name = event.tool_name;
  if (typeof name !== 'string' || !name) return parts;
  const key = `${String(event.step_index)}:${name}`;
  if (!seen.has(key)) {
    seen.add(key);
    parts.push(['tool_call', { name, input: event.tool_info ?? {} }]);
  }
  if (DONE_STATE.test(String(event.state ?? ''))) {
    parts.push(['tool_result', { name, output: '', isError: false }]);
  }
  return parts;
}

function toResult(event: Record<string, unknown>): ClaudeStreamResult {
  const usage = (event.usage ?? {}) as Record<string, unknown>;
  const num = (v: unknown): number => (typeof v === 'number' ? v : 0);
  const status = String(event.status ?? '');
  const text = [event.error, event.response].filter((v) => typeof v === 'string').join('\n');
  return {
    isError: status !== '' && status !== 'SUCCESS',
    apiErrorStatus: null,
    resultText: text,
    turns: num(event.num_turns),
    costUsd: null,
    inputTokens: num(usage.input_tokens ?? usage.inputTokens),
    outputTokens: num(usage.output_tokens ?? usage.outputTokens),
    cacheCreationTokens: 0,
    cacheReadTokens: num(usage.cache_read_tokens ?? usage.cacheReadTokens),
  };
}

/** Turns one stream-json line into transcript parts; non-JSON lines are ignored. */
export function parseAntigravityLine(raw: string, seen: Set<string> = new Set()): AntigravityLine {
  const empty: AntigravityLine = { parts: [], conversationId: null, result: null, turnEnded: false };
  let event: Record<string, unknown>;
  try {
    event = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return empty;
  }
  const id = typeof event.conversation_id === 'string' ? event.conversation_id : null;
  if (event.event === 'init') {
    const model = typeof event.model === 'string' ? event.model : null;
    return { ...empty, parts: [['session', { model }]] };
  }
  if (event.event === 'step_update') {
    return { ...empty, conversationId: id, parts: stepParts(event, seen) };
  }
  if (event.event !== 'result') return empty;
  const result = toResult(event);
  const parts: TranscriptPart[] = [['usage', { turns: result.turns }]];
  return { parts, conversationId: id, result, turnEnded: true };
}

export const antigravityCliLauncher: AgentLauncher = {
  id: 'antigravity-cli',
  start(request: LaunchRequest): LaunchHandle {
    return startAntigravity(request as AntigravityRequest);
  },
};

function startAntigravity(request: AntigravityRequest): LaunchHandle {
  const command = ['agy', ...buildAntigravityArgs(request).map(quote)].join(' ');
  const child = spawn(command, {
    cwd: request.cwd,
    shell: true,
    detached: process.platform !== 'win32',
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: buildRunnerEnv(process.env, request.env),
  });
  let conversationId: string | null = request.conversationId ?? null;
  let result: ClaudeStreamResult | null = null;
  let stopped = false;
  let stopAfterStep = false;
  let stderr = '';
  let buffer = '';
  const seen = new Set<string>();

  const kill = () => {
    stopped = true;
    if (child.pid) killProcessTree(child.pid);
  };
  const handle = (raw: string) => {
    const line = parseAntigravityLine(raw, seen);
    if (line.conversationId) conversationId = line.conversationId;
    if (line.result) {
      result = line.result;
      request.onUsage(line.result);
    }
    request.onPart(line.parts);
    if (line.parts.some(([type]) => type === 'tool_result')) {
      request.onStep();
      if (stopAfterStep) kill();
    }
    if (line.turnEnded && !stopped) finishTurn(child.stdin, request.nextMessage?.() ?? null);
  };
  const push = (chunk: string) => {
    buffer += chunk;
    let newline: number;
    while ((newline = buffer.indexOf('\n')) !== -1) {
      const raw = buffer.slice(0, newline).replace(/\r$/, '');
      buffer = buffer.slice(newline + 1);
      handle(raw);
    }
  };

  child.stdin?.on('error', () => {});
  child.stdin?.write(userLine(request.prompt), 'utf8');
  child.stdout?.on('data', (chunk: Buffer) => push(chunk.toString()));
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr = `${stderr}${chunk.toString()}`.slice(-4000);
  });

  const done = new Promise<LaunchOutcome>((resolve) => {
    const finish = (code: number | null) => {
      if (buffer) handle(buffer.replace(/\r$/, ''));
      buffer = '';
      resolve(outcome(code, stopped, result, stderr, conversationId));
    };
    child.on('error', (err) => {
      stderr += err.message;
      finish(null);
    });
    child.on('close', finish);
  });

  return {
    stop(options) {
      if (options?.afterStep) stopAfterStep = true;
      else kill();
    },
    wait: () => done,
  };
}

export function outcome(
  code: number | null,
  stopped: boolean,
  result: ClaudeStreamResult | null,
  stderr: string,
  sessionId: string | null,
): LaunchOutcome {
  const base = { code, retryAfterMs: null, sessionId };
  if (stopped) return { ...base, reason: 'stopped' };
  if (code === 0 && !result?.isError) return { ...base, reason: 'done' };
  const text = result?.resultText ?? '';
  const now = Date.now();
  const input = { resultIsError: result?.isError, apiErrorStatus: null, text, stderr };
  const limit = detectLimit(input, now);
  if (limit.limited) {
    const retryAfterMs = limit.resumeAt === null ? null : Math.max(0, limit.resumeAt - now);
    return { ...base, reason: 'limit', retryAfterMs };
  }
  if (AUTH_PATTERN.test(`${text}\n${stderr}`)) return { ...base, reason: 'auth' };
  return { ...base, reason: 'error' };
}
