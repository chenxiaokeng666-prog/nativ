import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_LIMIT_COOLDOWN_MS, LIMIT_PATTERN, parseLimitRetryAfter } from '../runner/limit.js';
import { PROVIDER_CHILD_ENV } from './claude-cli.js';
import { defaultSpawn, findOnPath } from './spawn.js';
import {
  ProviderError,
  stripJsonFence,
  type CompleteRequest,
  type Provider,
  type ProviderDeps,
} from './types.js';

const DEFAULT_TIMEOUT_MS = 120_000;
const AUTH_PATTERN = /authentication required|not (logged|signed) in|please (run|log ?in|sign ?in)|login required|unauthorized/i;
const EFFORT_SUFFIX = /^(.+)-(low|medium|high|xhigh|max)$/;

export interface AntigravityCliRequest extends CompleteRequest {
  /** Picks the model-id variant with this suffix; ignored for a model without variants. */
  effort?: string;
}

export interface AntigravityModel {
  /** The id without an effort suffix. */
  base: string;
  label: string;
  /** Effort levels offered; empty when the model has no adjustable effort. */
  efforts: string[];
  /** Full ids by effort; a model with no variants maps '' to its own id. */
  ids: Record<string, string>;
}

let neutralCwd: string | null = null;

function neutralWorkingDirectory(): string {
  if (neutralCwd && fs.existsSync(neutralCwd)) return neutralCwd;
  neutralCwd = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-agy-'));
  return neutralCwd;
}

/** Parses `agy models`: skips the Fetching line, splits `<id>TAB<label>`, groups effort variants. */
export function parseAntigravityModels(stdout: string): AntigravityModel[] {
  const groups = new Map<string, AntigravityModel>();
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.includes('\t')) continue;
    const [rawId, ...rest] = line.split('\t');
    const id = rawId.trim();
    if (!id) continue;
    const label = rest.join('\t').trim();
    const match = EFFORT_SUFFIX.exec(id);
    const base = match ? match[1] : id;
    const effort = match ? match[2] : '';
    let group = groups.get(base);
    if (!group) {
      group = { base, label: label.replace(/\s*\([^)]*\)\s*$/, '') || label, efforts: [], ids: {} };
      groups.set(base, group);
    }
    group.ids[effort] = id;
    if (effort) group.efforts.push(effort);
    else group.label = label;
  }
  return [...groups.values()];
}

/** The full model id for a base and effort; a model without that variant keeps its plain id. */
export function resolveAntigravityModel(models: AntigravityModel[], model: string, effort?: string): string {
  const group = models.find((m) => m.base === model || Object.values(m.ids).includes(model));
  if (!group) return model;
  if (effort && group.ids[effort]) return group.ids[effort];
  return group.ids[''] ?? model;
}

export interface AgyUsage {
  input_tokens?: number;
  output_tokens?: number;
  thinking_tokens?: number;
  cache_read_tokens?: number;
  total_tokens?: number;
}

interface AgyResult {
  status?: unknown;
  error?: unknown;
  response?: unknown;
  usage?: AgyUsage;
}

/** Finds the last `{"event":"result","result":{...}}` line of the stream-json output. */
function parseResult(stdout: string): AgyResult | null {
  const lines = stdout.split(/\r?\n/).reverse();
  for (const line of lines) {
    if (!line.trim().startsWith('{')) continue;
    try {
      const parsed = JSON.parse(line) as { event?: string; result?: AgyResult };
      if (parsed.event === 'result' && parsed.result) return parsed.result;
    } catch {
      // Not a JSON line; try the previous one.
    }
  }
  return null;
}

function errorText(value: unknown): string {
  if (typeof value === 'string') return value;
  const message = (value as { message?: unknown } | null)?.message;
  if (typeof message === 'string') return message;
  return value ? JSON.stringify(value) : '';
}

function failWith(detail: string, now: number, code: number | null): never {
  if (AUTH_PATTERN.test(detail)) {
    throw new ProviderError('NO_CREDENTIALS', 'Antigravity is not signed in. Run `agy` once to sign in.');
  }
  if (LIMIT_PATTERN.test(detail) || /\b429\b/.test(detail)) {
    const wait = parseLimitRetryAfter(detail, now) ?? DEFAULT_LIMIT_COOLDOWN_MS;
    throw new ProviderError('RATE_LIMITED', detail.slice(0, 300) || 'Antigravity limit reached.', wait);
  }
  throw new ProviderError('BAD_RESPONSE', (detail || `agy exited with code ${code}`).slice(0, 300));
}

export function createAntigravityCliProvider(deps: ProviderDeps = {}): Provider {
  const run = deps.spawn ?? defaultSpawn;
  const baseEnv = deps.env ?? process.env;
  const hasBinary = deps.hasBinary ?? ((name: string) => findOnPath(name, baseEnv) !== null);
  const now = deps.now ?? Date.now;
  const childEnv = { ...baseEnv, [PROVIDER_CHILD_ENV]: '1' };

  async function resolveModel(request: AntigravityCliRequest): Promise<string | undefined> {
    if (!request.model) return undefined;
    if (!request.effort) return request.model;
    const models = await listAntigravityModels(deps);
    return resolveAntigravityModel(models, request.model, request.effort);
  }

  return {
    id: 'antigravity-cli',
    // Empty on purpose: an unset model means no --model flag, so the CLI picks its own.
    defaultModel: '',

    hasCredentials(): boolean {
      if (baseEnv[PROVIDER_CHILD_ENV] === '1') return false;
      return hasBinary('agy');
    },

    async complete(request: AntigravityCliRequest): Promise<string> {
      if (baseEnv[PROVIDER_CHILD_ENV] === '1') {
        throw new ProviderError('NO_CREDENTIALS', 'Refusing to start Antigravity from inside a nativ provider call.');
      }
      const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS;
      const model = await resolveModel(request);
      const args = ['--output-format', 'stream-json', '--input-format', 'stream-json'];
      if (model) args.push('--model', model);
      const content = request.system ? `${request.system}\n\n${request.prompt}` : request.prompt;
      const input = `${JSON.stringify({ event: 'user', message: { content } })}\n`;

      const result = await run('agy', args, { cwd: neutralWorkingDirectory(), env: childEnv, input, timeoutMs });
      if (result.notFound) throw new ProviderError('NO_CREDENTIALS', 'The agy executable was not found on PATH.');
      if (result.timedOut) throw new ProviderError('TIMEOUT', `Antigravity did not answer within ${timeoutMs}ms.`);

      const parsed = parseResult(result.stdout);
      const status = typeof parsed?.status === 'string' ? parsed.status.toUpperCase() : '';
      if (result.code !== 0 || (status && status !== 'SUCCESS')) {
        failWith(`${errorText(parsed?.error)} ${result.stderr}`.trim(), now(), result.code);
      }
      const text = typeof parsed?.response === 'string' ? parsed.response : '';
      if (!text.trim()) throw new ProviderError('BAD_RESPONSE', 'Antigravity returned an empty result.');
      return request.json ? stripJsonFence(text) : text;
    },
  };
}

/** Models from `agy models`, grouped by base id with their effort variants. */
export async function listAntigravityModels(deps: ProviderDeps = {}): Promise<AntigravityModel[]> {
  const run = deps.spawn ?? defaultSpawn;
  const result = await run('agy', ['models'], {
    cwd: neutralWorkingDirectory(),
    env: { ...(deps.env ?? process.env), [PROVIDER_CHILD_ENV]: '1' },
    input: '',
    timeoutMs: 30_000,
  });
  if (result.notFound) throw new ProviderError('NO_CREDENTIALS', 'The agy executable was not found on PATH.');
  if (result.timedOut) throw new ProviderError('TIMEOUT', 'agy models timed out.');
  if (result.code !== 0) {
    const detail = `${result.stderr} ${result.stdout}`.trim();
    if (AUTH_PATTERN.test(detail)) throw new ProviderError('NO_CREDENTIALS', 'Antigravity is not signed in.');
    throw new ProviderError('BAD_RESPONSE', detail.slice(0, 300) || 'agy models failed.');
  }
  return parseAntigravityModels(result.stdout);
}
