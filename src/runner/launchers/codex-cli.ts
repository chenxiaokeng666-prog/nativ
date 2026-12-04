import { spawn as nodeSpawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { buildRunnerEnv, type ClaudeStreamResult } from '../cli-config.js';
import { killProcessTree } from '../process-utils.js';
import type { TranscriptPart } from '../transcript.js';
import { detectLimit } from '../limit.js';
import type { AgentLauncher, LaunchHandle, LaunchOutcome, LaunchRequest } from './types.js';

const AUTH_PATTERN = /not logged in|please (run|log ?in)|codex login|unauthorized|invalid credentials/i;

export const CODEX_UNTRUSTED_MESSAGE =
  "Codex ignores this project's nativ hooks until you trust them: " +
  'run codex, type /hooks and choose Trust. Do it again after nativ rewrites its hooks.';

export interface CodexLauncherDeps {
  /** Same trust check as nativ doctor; tests fake it. */
  isTrusted: (cwd: string) => boolean;
  spawn?: (command: string, args: string[], options: SpawnOptions) => ChildProcess;
}

/** The refusal outcome carries the fixed message for the card. */
export interface CodexLineEvent {
  parts: TranscriptPart[];
  threadId?: string;
  usage?: ClaudeStreamResult;
  failure?: string;
  stepDone?: boolean;
}

const EMPTY_USAGE = { cacheCreationTokens: 0, cacheReadTokens: 0, costUsd: null, turns: 1 };

// Codex gives a path and a change kind, no diff; counts come only from a diff when it sends one.
function editFields(item: any, change: any): Record<string, unknown> {
  const path = String(change?.path ?? '');
  const diff: string = typeof change?.diff === 'string' ? change.diff : '';
  const lines = diff.split('\n');
  const added = lines.filter((l) => l.startsWith('+') && !l.startsWith('+++')).length;
  const removed = lines.filter((l) => l.startsWith('-') && !l.startsWith('---')).length;
  return { id: item.id, tool: 'file_change', path, target: path, kind: change?.kind, added, removed, diff };
}

function itemEvent(item: any): CodexLineEvent {
  switch (item?.type) {
    case 'agent_message':
      return { parts: [['assistant_text', { text: String(item.text ?? '') }]] };
    case 'reasoning':
      return { parts: [['thinking', { text: String(item.text ?? '') }]] };
    case 'command_execution':
      return {
        stepDone: true,
        parts: [
          ['tool_call', { id: item.id, name: 'shell', input: { command: item.command } }],
          ['tool_result', {
            id: item.id,
            isError: (item.exit_code ?? 0) !== 0,
            output: String(item.aggregated_output ?? ''),
          }],
        ],
      };
    case 'file_change': {
      const changes = Array.isArray(item.changes) ? item.changes : [];
      const parts = changes.map((c: any): TranscriptPart => ['edit', editFields(item, c)]);
      return { stepDone: true, parts };
    }
    default:
      return { parts: [] };
  }
}

function turnUsage(event: any): CodexLineEvent {
  const u = event.usage ?? {};
  const usage: ClaudeStreamResult = {
    ...EMPTY_USAGE,
    isError: false,
    apiErrorStatus: null,
    resultText: '',
    inputTokens: Number(u.input_tokens) || 0,
    outputTokens: Number(u.output_tokens) || 0,
  };
  const fields = { scope: 'run', inputTokens: usage.inputTokens, outputTokens: usage.outputTokens };
  return { parts: [['usage', fields]], usage };
}

/** One line of `codex exec --json` as transcript parts. Unknown events are dropped. */
export function codexLineEvent(line: string): CodexLineEvent {
  const trimmed = line.trim();
  if (!trimmed) return { parts: [] };
  let event: any;
  try {
    event = JSON.parse(trimmed);
  } catch {
    return { parts: [['note', { text: trimmed }]] };
  }
  switch (event?.type) {
    case 'thread.started':
      return { parts: [['session', { sessionId: event.thread_id }]], threadId: event.thread_id };
    case 'item.completed':
      return itemEvent(event.item);
    case 'turn.completed':
      return turnUsage(event);
    case 'turn.failed':
      return { parts: [], failure: String(event.error?.message ?? 'turn failed') };
    case 'error':
      return { parts: [], failure: String(event.message ?? 'error') };
    default:
      return { parts: [] };
  }
}

export function codexArgs(request: Pick<LaunchRequest, 'model' | 'effort'>): string[] {
  const args = ['exec', '--json', '-s', 'workspace-write'];
  if (request.model) args.push('-m', request.model);
  if (request.effort) args.push('-c', `model_reasoning_effort=${request.effort}`);
  args.push('-');
  return args;
}

export function createCodexLauncher(deps: CodexLauncherDeps): AgentLauncher {
  return { id: 'codex-cli', start: (request) => startCodex(request, deps) };
}

function refused(): LaunchHandle {
  const result: LaunchOutcome = {
    code: null,
    reason: 'auth',
    retryAfterMs: null,
    sessionId: null,
    message: CODEX_UNTRUSTED_MESSAGE,
  };
  return { stop() {}, wait: () => Promise.resolve(result) };
}

function startCodex(request: LaunchRequest, deps: CodexLauncherDeps): LaunchHandle {
  if (!deps.isTrusted(request.cwd)) return refused();
  const spawn = deps.spawn ?? nodeSpawn;
  const child = spawn('codex', codexArgs(request), {
    cwd: request.cwd,
    shell: process.platform === 'win32',
    detached: process.platform !== 'win32',
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: buildRunnerEnv(process.env, request.env),
  });
  let sessionId: string | null = null;
  let failure = '';
  let stopped = false;
  let stopAfterStep = false;
  let stderr = '';
  let buffer = '';

  const kill = () => {
    stopped = true;
    if (child.pid) killProcessTree(child.pid);
  };
  const handle = (line: string) => {
    const event = codexLineEvent(line);
    if (event.threadId) sessionId = event.threadId;
    if (event.failure) failure = event.failure;
    if (event.usage) request.onUsage(event.usage);
    request.onPart(event.parts);
    if (!event.stepDone) return;
    request.onStep();
    if (stopAfterStep) kill();
  };
  const push = (chunk: string) => {
    buffer += chunk;
    let newline: number;
    while ((newline = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newline).replace(/\r$/, '');
      buffer = buffer.slice(newline + 1);
      handle(line);
    }
  };

  child.stdin?.on('error', () => {});
  child.stdin?.end(request.prompt, 'utf8');
  child.stdout?.on('data', (chunk: Buffer) => push(chunk.toString()));
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr = `${stderr}${chunk.toString()}`.slice(-4000);
  });

  const done = new Promise<LaunchOutcome>((resolve) => {
    const finish = (code: number | null) => {
      if (buffer) handle(buffer);
      buffer = '';
      resolve(outcome(code, stopped, failure, stderr, sessionId));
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
  failure: string,
  stderr: string,
  sessionId: string | null,
): LaunchOutcome {
  const base = { code, retryAfterMs: null, sessionId };
  if (stopped) return { ...base, reason: 'stopped' };
  if (code === 0 && !failure) return { ...base, reason: 'done' };
  const now = Date.now();
  const limit = detectLimit({ text: failure, stderr }, now);
  if (limit.limited) {
    const retryAfterMs = limit.resumeAt === null ? null : Math.max(0, limit.resumeAt - now);
    return { ...base, reason: 'limit', retryAfterMs };
  }
  if (AUTH_PATTERN.test(`${failure}\n${stderr}`)) return { ...base, reason: 'auth' };
  return { ...base, reason: 'error' };
}
