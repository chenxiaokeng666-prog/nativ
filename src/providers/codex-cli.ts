import { DEFAULT_LIMIT_COOLDOWN_MS, LIMIT_PATTERN, parseLimitRetryAfter } from '../runner/limit.js';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PROVIDER_CHILD_ENV } from './claude-cli.js';
import {
  ProviderError,
  stripJsonFence,
  type CompleteRequest,
  type Provider,
  type ProviderDeps,
  type SpawnRequest,
  type SpawnResult,
} from './types.js';

const DEFAULT_TIMEOUT_MS = 120_000;
const AUTH_PATTERN = /not logged in|please (run|log ?in)|login required|unauthorized|invalid api key/i;

export interface CodexCliRequest extends CompleteRequest {
  /** Passed as `-c model_reasoning_effort=<value>`; unset passes nothing. */
  effort?: string;
}

let neutralCwd: string | null = null;

function neutralWorkingDirectory(): string {
  if (neutralCwd && fs.existsSync(neutralCwd)) return neutralCwd;
  neutralCwd = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-codex-'));
  return neutralCwd;
}

function defaultHasBinary(name: string): boolean {
  const probe = process.platform === 'win32' ? 'where' : 'which';
  try {
    return spawnSync(probe, [name], { stdio: 'ignore' }).status === 0;
  } catch {
    return false;
  }
}

function defaultSpawn(command: string, args: string[], request: SpawnRequest): Promise<SpawnResult> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;
    const finish = (result: SpawnResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    // No shell: the prompt travels over stdin and arguments are passed verbatim.
    const child = spawn(command, args, {
      cwd: request.cwd, env: request.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
    });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, request.timeoutMs);
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
    child.on('error', (err: NodeJS.ErrnoException) =>
      finish({ code: null, stdout, stderr: err.message, timedOut: false, notFound: err.code === 'ENOENT' }),
    );
    child.on('close', (code) => finish({ code, stdout, stderr, timedOut }));
    child.stdin.on('error', () => undefined);
    child.stdin.end(request.input);
  });
}

interface CodexEvent {
  type?: string;
  message?: unknown;
  error?: { message?: unknown };
  item?: { type?: string; text?: unknown };
}

function parseEvents(stdout: string): CodexEvent[] {
  const events: CodexEvent[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim().startsWith('{')) continue;
    try {
      events.push(JSON.parse(line) as CodexEvent);
    } catch {
      // A partial or non-JSON line is progress noise, not an event.
    }
  }
  return events;
}

function lastAgentMessage(events: CodexEvent[]): string {
  const messages = events
    .filter((e) => e.type === 'item.completed' && e.item?.type === 'agent_message')
    .map((e) => e.item?.text);
  const last = messages[messages.length - 1];
  return typeof last === 'string' ? last : '';
}

function failureText(events: CodexEvent[], stderr: string): string {
  const parts = events
    .filter((e) => e.type === 'error' || e.type === 'turn.failed')
    .map((e) => e.error?.message ?? e.message)
    .filter((m): m is string => typeof m === 'string');
  return `${parts.join(' ')} ${stderr}`.trim();
}

export function createCodexCliProvider(deps: ProviderDeps = {}): Provider {
  const run = deps.spawn ?? defaultSpawn;
  const hasBinary = deps.hasBinary ?? defaultHasBinary;
  const now = deps.now ?? Date.now;
  const baseEnv = deps.env ?? process.env;

  return {
    id: 'codex-cli',
    // Empty on purpose: the model comes from settings or the request, never from this file.
    defaultModel: '',

    hasCredentials(): boolean {
      if (baseEnv[PROVIDER_CHILD_ENV] === '1') return false;
      return hasBinary('codex');
    },

    async complete(request: CodexCliRequest): Promise<string> {
      if (baseEnv[PROVIDER_CHILD_ENV] === '1') {
        throw new ProviderError('NO_CREDENTIALS', 'Refusing to start Codex from inside a nativ provider call.');
      }
      if (!request.model) {
        throw new ProviderError('BAD_RESPONSE', 'No model set for codex-cli. Set roles.<role>.model in settings.');
      }
      const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS;
      const args = ['exec', '--json', '--skip-git-repo-check', '--ephemeral', '-m', request.model];
      if (request.effort) args.push('-c', `model_reasoning_effort=${request.effort}`);
      args.push('-');
      const input = request.system ? `${request.system}\n\n${request.prompt}` : request.prompt;

      const result = await run('codex', args, {
        cwd: neutralWorkingDirectory(),
        env: { ...baseEnv, [PROVIDER_CHILD_ENV]: '1' },
        input,
        timeoutMs,
      });

      if (result.notFound) throw new ProviderError('NO_CREDENTIALS', 'The codex executable was not found on PATH.');
      if (result.timedOut) throw new ProviderError('TIMEOUT', `Codex did not answer within ${timeoutMs}ms.`);

      const events = parseEvents(result.stdout);
      const failed = result.code !== 0 || events.some((e) => e.type === 'turn.failed');
      if (failed) {
        const detail = failureText(events, result.stderr);
        if (LIMIT_PATTERN.test(detail) || /\b429\b/.test(detail)) {
          const wait = parseLimitRetryAfter(detail, now()) ?? DEFAULT_LIMIT_COOLDOWN_MS;
          throw new ProviderError('RATE_LIMITED', detail.slice(0, 300) || 'Codex usage limit reached.', wait);
        }
        if (AUTH_PATTERN.test(detail)) {
          throw new ProviderError('NO_CREDENTIALS', 'Codex is not logged in. Run `codex login`.');
        }
        throw new ProviderError('BAD_RESPONSE', (detail || `codex exited with code ${result.code}`).slice(0, 300));
      }

      const text = lastAgentMessage(events);
      if (!text.trim()) throw new ProviderError('BAD_RESPONSE', 'Codex returned an empty result.');
      return request.json ? stripJsonFence(text) : text;
    },
  };
}

function modelId(entry: unknown): unknown {
  if (typeof entry === 'string') return entry;
  const record = entry as { slug?: unknown; id?: unknown } | null;
  return record?.slug ?? record?.id;
}

/** Model ids from `codex debug models`; the catalog is an array or an object holding `models`. */
export async function listCodexModels(deps: ProviderDeps = {}): Promise<string[]> {
  const run = deps.spawn ?? defaultSpawn;
  const result = await run('codex', ['debug', 'models'], {
    cwd: neutralWorkingDirectory(),
    env: { ...(deps.env ?? process.env), [PROVIDER_CHILD_ENV]: '1' },
    input: '',
    timeoutMs: 30_000,
  });
  if (result.notFound) throw new ProviderError('NO_CREDENTIALS', 'The codex executable was not found on PATH.');
  if (result.timedOut) throw new ProviderError('TIMEOUT', 'codex debug models timed out.');
  if (result.code !== 0) {
    throw new ProviderError('BAD_RESPONSE', result.stderr.slice(0, 300) || 'codex debug models failed.');
  }
  let catalog: unknown;
  try {
    catalog = JSON.parse(result.stdout);
  } catch {
    throw new ProviderError('BAD_RESPONSE', 'codex debug models did not print JSON.');
  }
  const list = Array.isArray(catalog) ? catalog : (catalog as { models?: unknown } | null)?.models;
  if (!Array.isArray(list)) throw new ProviderError('BAD_RESPONSE', 'codex debug models had no model list.');
  return list.map(modelId).filter((id): id is string => typeof id === 'string');
}
