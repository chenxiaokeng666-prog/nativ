import { spawn } from 'node:child_process';
import { buildRunnerEnv, type ClaudeStreamResult } from '../cli-config.js';
import { killProcessTree } from '../process-utils.js';
import type { TranscriptPart } from '../transcript.js';
import { detectLimit } from '../limit.js';
import type { AgentLauncher, LaunchHandle, LaunchOutcome, LaunchRequest } from './types.js';

const AUTH_PATTERN =
  /not logged in|please sign in|login required|unauthenticated|invalid credentials|authentication/i;
const EDIT_TOOLS = new Set(['replace', 'write_file', 'edit', 'edit_file']);
const MODEL_PATTERN = /^[\w.:-]+$/;

export interface GeminiLine {
  parts: TranscriptPart[];
  sessionId: string | null;
  result: ClaudeStreamResult | null;
  /** A streamed text chunk; the assembler joins consecutive chunks. */
  delta?: string;
}

/** Joins consecutive delta chunks into one assistant_text part. */
export class GeminiAssembler {
  private pending = '';

  push(line: GeminiLine): TranscriptPart[] {
    if (line.delta !== undefined) {
      this.pending += line.delta;
      return [];
    }
    return [...this.flush(), ...line.parts];
  }

  flush(): TranscriptPart[] {
    const text = this.pending;
    this.pending = '';
    return text ? [['assistant_text', { text }]] : [];
  }
}

const num = (value: unknown): number => (typeof value === 'number' ? value : 0);

// input_tokens already counts cached tokens, so keep only the fresh part.
function uncachedInput(stats: any): number {
  if (typeof stats.input === 'number') return stats.input;
  return Math.max(0, num(stats.input_tokens) - num(stats.cached));
}

const splitLines = (text: unknown): string[] => (typeof text === 'string' && text ? text.split('\n') : []);

// Only lines the tool call carries: old_string as removed, new_string or content as added.
function editFields(input: any): { added: number; removed: number; diff: string } {
  const removedLines = splitLines(input.old_string);
  const addedLines = splitLines(input.new_string ?? input.content);
  const diff = [...removedLines.map((l) => `-${l}`), ...addedLines.map((l) => `+${l}`)].join('\n');
  return { added: addedLines.length, removed: removedLines.length, diff };
}

function toolParts(event: any): TranscriptPart[] {
  const name = String(event.tool_name ?? '');
  const input = event.parameters ?? {};
  if (!EDIT_TOOLS.has(name)) return [['tool_call', { id: event.tool_id, name, input }]];
  const path = String(input.file_path ?? input.path ?? '');
  return [['edit', { id: event.tool_id, tool: name, path, target: path, ...editFields(input) }]];
}

function resultOf(event: any): ClaudeStreamResult {
  const stats = event.stats ?? {};
  return {
    isError: event.status !== undefined && event.status !== 'success',
    apiErrorStatus: null,
    resultText: String(event.error?.message ?? event.error ?? ''),
    turns: 0,
    costUsd: null,
    inputTokens: uncachedInput(stats),
    outputTokens: num(stats.output_tokens),
    cacheCreationTokens: 0,
    cacheReadTokens: num(stats.cached),
  };
}

function eventLine(event: any): GeminiLine {
  const line: GeminiLine = { parts: [], sessionId: null, result: null };
  switch (event?.type) {
    case 'init':
      line.sessionId = event.session_id ?? null;
      line.parts = [['session', { model: event.model }]];
      break;
    case 'message':
      if (event.role !== 'assistant' || !String(event.content ?? '').trim()) break;
      if (event.delta === true) line.delta = String(event.content);
      else line.parts = [['assistant_text', { text: event.content }]];
      break;
    case 'tool_use':
      line.parts = toolParts(event);
      break;
    case 'tool_result':
      line.parts = [['tool_result', {
        id: event.tool_id,
        isError: event.status === 'error',
        output: String(event.output ?? event.error?.message ?? ''),
      }]];
      break;
    case 'error':
      if (event.severity === 'error') line.result = resultOf({ status: 'error', error: event.message });
      else line.parts = [['note', { text: String(event.message ?? '') }]];
      break;
    case 'result':
      line.result = resultOf(event);
      break;
  }
  return line;
}

/** Maps one line of `gemini -o stream-json` to transcript parts. Unknown events are dropped. */
export function parseGeminiLine(line: string): GeminiLine {
  const trimmed = line.trim();
  if (!trimmed) return { parts: [], sessionId: null, result: null };
  try {
    return eventLine(JSON.parse(trimmed));
  } catch {
    return { parts: [['note', { text: trimmed }]], sessionId: null, result: null };
  }
}

/** Decides why a run ended: stopped, done, limit, auth or error. */
export function geminiOutcome(
  code: number | null,
  stopped: boolean,
  result: ClaudeStreamResult | null,
  stderr: string,
  sessionId: string | null,
): LaunchOutcome {
  const base = { code, retryAfterMs: null, sessionId };
  if (stopped) return { ...base, reason: 'stopped' };
  if (code === 0 && !result?.isError) return { ...base, reason: 'done' };
  if (code === 41) return { ...base, reason: 'auth' };
  if (code === 53) return { ...base, reason: 'error' };
  const text = result?.resultText ?? '';
  const now = Date.now();
  const limit = detectLimit({ resultIsError: result?.isError, text, stderr }, now);
  if (limit.limited) {
    const retryAfterMs = limit.resumeAt === null ? null : Math.max(0, limit.resumeAt - now);
    return { ...base, reason: 'limit', retryAfterMs };
  }
  if (AUTH_PATTERN.test(`${text}\n${stderr}`)) return { ...base, reason: 'auth' };
  return { ...base, reason: 'error' };
}

export function buildGeminiCommand(model: string | null): string {
  if (model && !MODEL_PATTERN.test(model)) throw new Error(`Invalid Gemini model name: ${model}`);
  const modelFlag = model ? ` -m ${model}` : '';
  return `gemini -o stream-json${modelFlag} -p ""`;
}

export const geminiCliLauncher: AgentLauncher = {
  id: 'gemini-cli',
  start(request: LaunchRequest): LaunchHandle {
    return startGemini(request);
  },
};

function startGemini(request: LaunchRequest): LaunchHandle {
  const child = spawn(buildGeminiCommand(request.model), {
    cwd: request.cwd,
    shell: true,
    detached: process.platform !== 'win32',
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: buildRunnerEnv(process.env, request.env),
  });
  let sessionId: string | null = null;
  let result: ClaudeStreamResult | null = null;
  let stopped = false;
  let stopAfterStep = false;
  let stderr = '';
  let buffer = '';
  const assembler = new GeminiAssembler();

  const kill = () => {
    stopped = true;
    if (child.pid) killProcessTree(child.pid);
  };
  const handle = (text: string) => {
    const line = parseGeminiLine(text);
    sessionId = line.sessionId ?? sessionId;
    if (line.result) {
      result = line.result;
      request.onUsage(line.result);
    }
    const parts = assembler.push(line);
    request.onPart(parts);
    if (!parts.some(([type]) => type === 'tool_result')) return;
    request.onStep();
    if (stopAfterStep) kill();
  };
  const drain = (chunk: string) => {
    buffer += chunk;
    let newline: number;
    while ((newline = buffer.indexOf('\n')) !== -1) {
      handle(buffer.slice(0, newline));
      buffer = buffer.slice(newline + 1);
    }
  };

  child.stdin?.on('error', () => {});
  child.stdin?.end(request.prompt, 'utf8');
  child.stdout?.on('data', (chunk: Buffer) => drain(chunk.toString()));
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr = `${stderr}${chunk.toString()}`.slice(-4000);
  });

  const done = new Promise<LaunchOutcome>((resolve) => {
    const finish = (code: number | null) => {
      handle(buffer);
      buffer = '';
      request.onPart(assembler.flush());
      if (code === 53) request.onPart([['note', { text: 'Gemini stopped: turn limit reached (exit 53).' }]]);
      resolve(geminiOutcome(code, stopped, result, stderr, sessionId));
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
