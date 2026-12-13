import { spawn } from 'node:child_process';
import {
  buildDefaultClaudeCommand,
  buildRunnerEnv,
  formatClaudeStreamLine,
  type ClaudeStreamLine,
  type ClaudeStreamResult,
} from '../cli-config.js';
import { killProcessTree } from '../process-utils.js';
import { streamLineParts, type TranscriptPart } from '../transcript.js';
import { detectLimit } from '../limit.js';
import type { AgentLauncher, LaunchHandle, LaunchOutcome, LaunchRequest } from './types.js';

const AUTH_PATTERN = /not logged in|please run \/login|authentication_error|invalid credentials/i;

export interface StreamLineEvent {
  line: ClaudeStreamLine;
  parts: TranscriptPart[];
}

/** Splits stdout into stream-json lines; a partial last line waits for flush. */
export class ClaudeStreamReader {
  private buffer = '';

  constructor(private readonly onLine: (event: StreamLineEvent) => void) {}

  /** Returns the pending text when it grows past maxBytes without a newline, else null. */
  push(chunk: string, maxBytes = Infinity): string | null {
    this.buffer += chunk;
    let newline: number;
    while ((newline = this.buffer.indexOf('\n')) !== -1) {
      const line = this.buffer.slice(0, newline).replace(/\r$/, '');
      this.buffer = this.buffer.slice(newline + 1);
      this.emit(line);
    }
    if (this.buffer.length <= maxBytes) return null;
    const raw = this.buffer;
    this.buffer = '';
    return raw;
  }

  flush(): void {
    const rest = this.buffer;
    this.buffer = '';
    if (rest) this.emit(rest);
  }

  private emit(line: string): void {
    this.onLine({ line: formatClaudeStreamLine(line), parts: streamLineParts(line) });
  }
}

export const claudeCliLauncher: AgentLauncher = {
  id: 'claude-cli',
  start(request: LaunchRequest): LaunchHandle {
    return startClaude(request);
  },
};

function startClaude(request: LaunchRequest): LaunchHandle {
  const { model, effort, settingsFile } = request;
  const command = buildDefaultClaudeCommand(null, model, settingsFile, effort);
  const child = spawn(command, {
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

  const kill = () => {
    stopped = true;
    if (child.pid) killProcessTree(child.pid);
  };
  const reader = new ClaudeStreamReader(({ line, parts }) => {
    if (line.sessionId) sessionId = line.sessionId;
    if (line.result) {
      result = line.result;
      request.onUsage(line.result);
    }
    request.onPart(parts);
    if (!parts.some(([type]) => type === 'tool_result')) return;
    request.onStep();
    if (stopAfterStep) kill();
  });

  child.stdin?.on('error', () => {});
  child.stdin?.end(request.prompt, 'utf8');
  child.stdout?.on('data', (chunk: Buffer) => reader.push(chunk.toString()));
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr = `${stderr}${chunk.toString()}`.slice(-4000);
  });

  const done = new Promise<LaunchOutcome>((resolve) => {
    const finish = (code: number | null) => {
      reader.flush();
      resolve(outcome(code, stopped, result, stderr, sessionId));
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

function outcome(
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
  const input = { resultIsError: result?.isError, apiErrorStatus: result?.apiErrorStatus ?? null, text, stderr };
  const limit = detectLimit(input, now);
  if (limit.limited) {
    const retryAfterMs = limit.resumeAt === null ? null : Math.max(0, limit.resumeAt - now);
    return { ...base, reason: 'limit', retryAfterMs };
  }
  if (AUTH_PATTERN.test(`${text}\n${stderr}`)) return { ...base, reason: 'auth' };
  return { ...base, reason: 'error' };
}
