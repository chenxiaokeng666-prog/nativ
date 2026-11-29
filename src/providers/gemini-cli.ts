import { spawn, spawnSync } from 'node:child_process';
import { DEFAULT_LIMIT_COOLDOWN_MS, LIMIT_PATTERN, parseLimitRetryAfter } from '../runner/limit.js';
import { checkAccess, type AccessResult } from './access.js';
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
const AUTH_PATTERN = /not logged in|sign in|log in|login|authenticat|credentials/i;

function defaultHasBinary(name: string): boolean {
  const probe = process.platform === 'win32' ? 'where' : 'which';
  return spawnSync(probe, [name], { stdio: 'ignore' }).status === 0;
}

function defaultSpawn(command: string, args: string[], req: SpawnRequest): Promise<SpawnResult> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    // shell is needed on Windows, where the gemini launcher is a .cmd file.
    const child = spawn(command, args, {
      cwd: req.cwd, env: req.env, shell: process.platform === 'win32', windowsHide: true,
    });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, req.timeoutMs);
    child.stdout.setEncoding('utf8').on('data', (c: string) => (stdout += c));
    child.stderr.setEncoding('utf8').on('data', (c: string) => (stderr += c));
    child.on('error', (err: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      resolve({ code: null, stdout, stderr: err.message, timedOut: false, notFound: err.code === 'ENOENT' });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });
    child.stdin.on('error', () => undefined);
    child.stdin.end(req.input);
  });
}

interface GeminiCliOutput {
  response?: unknown;
  error?: { message?: string } | string | null;
}

function errorText(parsed: GeminiCliOutput | null, stderr: string): string {
  const err = parsed?.error;
  const message = typeof err === 'string' ? err : err?.message ?? '';
  return `${message} ${stderr}`.trim();
}

function classifyFailure(detail: string, now: number, exitCode: number | null): ProviderError {
  if (LIMIT_PATTERN.test(detail) || /429|quota|exhausted/i.test(detail)) {
    const wait = parseLimitRetryAfter(detail, now) ?? DEFAULT_LIMIT_COOLDOWN_MS;
    return new ProviderError('RATE_LIMITED', detail.slice(0, 300) || 'Gemini limit reached.', wait);
  }
  if (AUTH_PATTERN.test(detail)) {
    return new ProviderError('NO_CREDENTIALS', 'Gemini CLI is not signed in. Run `gemini` once to sign in.');
  }
  return new ProviderError('BAD_RESPONSE', (detail || `gemini exited with code ${exitCode}`).slice(0, 300));
}

export function createGeminiCliProvider(deps: ProviderDeps = {}): Provider {
  const run = deps.spawn ?? defaultSpawn;
  const hasBinary = deps.hasBinary ?? defaultHasBinary;
  const now = deps.now ?? Date.now;
  const baseEnv = deps.env ?? process.env;

  return {
    id: 'gemini-cli',
    // Empty means "let the CLI pick its own default": no -m flag is sent.
    defaultModel: '',

    hasCredentials(): boolean {
      if (baseEnv[PROVIDER_CHILD_ENV] === '1') return false;
      return hasBinary('gemini');
    },

    async complete(request: CompleteRequest, root: string): Promise<string> {
      if (baseEnv[PROVIDER_CHILD_ENV] === '1') {
        throw new ProviderError('NO_CREDENTIALS', 'Refusing to start Gemini from inside a nativ provider call.');
      }
      const args = ['-p', '', '-o', 'json'];
      if (request.model) args.push('-m', request.model);
      const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS;
      const input = request.system ? `${request.system}\n\n${request.prompt}` : request.prompt;

      const result = await run('gemini', args, {
        cwd: root,
        env: { ...baseEnv, [PROVIDER_CHILD_ENV]: '1' },
        input,
        timeoutMs,
      });
      if (result.notFound) throw new ProviderError('NO_CREDENTIALS', 'The gemini executable was not found on PATH.');
      if (result.timedOut) throw new ProviderError('TIMEOUT', `Gemini did not answer within ${timeoutMs}ms.`);

      let parsed: GeminiCliOutput | null = null;
      try {
        parsed = JSON.parse(result.stdout) as GeminiCliOutput;
      } catch {
        parsed = null;
      }
      const text = typeof parsed?.response === 'string' ? parsed.response : '';
      if (result.code !== 0 || parsed?.error) {
        throw classifyFailure(errorText(parsed, result.stderr), now(), result.code);
      }
      if (!text.trim()) throw new ProviderError('BAD_RESPONSE', 'Gemini returned an empty result.');
      return request.json ? stripJsonFence(text) : text;
    },
  };
}

/** Sign-in state of the Gemini CLI, from presence signals only. */
export function geminiCliAccess(root: string, deps: ProviderDeps = {}): Promise<AccessResult> {
  return checkAccess(root, 'gemini-cli', { ...deps, spawn: deps.spawn ?? defaultSpawn });
}

/** The CLI has no list command (docs/provider-clis.md), so there is nothing to list. */
export function listGeminiCliModels(): string[] {
  return [];
}
