import { loadEnvFiles } from '../db/env-parser.js';
import { ProviderError, stripJsonFence, type CompleteRequest, type Provider, type ProviderDeps } from './types.js';

const DEFAULT_TIMEOUT_MS = 60_000;
const BASE_URL = 'https://api.openai.com/v1';

/** Resolves the OpenAI key from .env files or the environment; the value is never logged or stored. */
export function resolveOpenAiApiKey(root: string, env: NodeJS.ProcessEnv = process.env): string | null {
  try {
    const key = loadEnvFiles(root).OPENAI_API_KEY || env.OPENAI_API_KEY;
    if (typeof key === 'string' && key.trim().length > 0) return key.trim();
  } catch {
    // Air-gap guard: an unreadable env file counts as no key.
  }
  return null;
}

async function send(doFetch: typeof fetch, url: string, init: RequestInit, timeout: number): Promise<Response> {
  let res: Response;
  try {
    res = await doFetch(url, { ...init, signal: AbortSignal.timeout(timeout) });
  } catch (err) {
    const name = (err as { name?: string } | null)?.name ?? '';
    if (name === 'TimeoutError' || name === 'AbortError') {
      throw new ProviderError('TIMEOUT', `OpenAI did not answer within ${timeout}ms.`);
    }
    throw new ProviderError('TRANSIENT', err instanceof Error ? err.message : String(err));
  }
  if (res.status === 429) {
    const seconds = Number(res.headers.get('retry-after'));
    const wait = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : undefined;
    throw new ProviderError('RATE_LIMITED', 'OpenAI rate limit reached.', wait);
  }
  if (res.status === 401 || res.status === 403) {
    throw new ProviderError('NO_CREDENTIALS', 'The OpenAI API key was rejected.');
  }
  if (res.status >= 500) throw new ProviderError('TRANSIENT', `OpenAI responded with HTTP ${res.status}.`);
  if (!res.ok) throw new ProviderError('BAD_RESPONSE', `OpenAI responded with HTTP ${res.status}.`);
  return res;
}

async function readJson<T>(res: Response): Promise<T> {
  try {
    return (await res.json()) as T;
  } catch {
    throw new ProviderError('BAD_RESPONSE', 'OpenAI returned a body that is not JSON.');
  }
}

export interface OpenAiApiRequest extends CompleteRequest {
  /** Sent as `reasoning_effort`; unset sends nothing. */
  effort?: string;
}

export function createOpenAiApiProvider(deps: ProviderDeps = {}): Provider {
  const env = deps.env ?? process.env;
  const doFetch = deps.fetch ?? globalThis.fetch;

  return {
    id: 'openai-api',
    // Empty on purpose: the model comes from settings or the request, never from this file.
    defaultModel: '',

    hasCredentials(root: string): boolean {
      return resolveOpenAiApiKey(root, env) !== null;
    },

    async complete(request: OpenAiApiRequest, root: string): Promise<string> {
      const apiKey = resolveOpenAiApiKey(root, env);
      if (!apiKey) throw new ProviderError('NO_CREDENTIALS', 'OPENAI_API_KEY is not set.');
      if (!request.model) {
        throw new ProviderError('BAD_RESPONSE', 'No model set for openai-api. Set roles.<role>.model in settings.');
      }
      const messages = [
        ...(request.system ? [{ role: 'system', content: request.system }] : []),
        { role: 'user', content: request.prompt },
      ];
      const body = {
        model: request.model,
        messages,
        ...(request.json ? { response_format: { type: 'json_object' } } : {}),
        ...(request.effort ? { reasoning_effort: request.effort } : {}),
      };
      // The key travels in a header only, never the URL or body.
      const res = await send(doFetch, `${BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify(body),
      }, request.timeoutMs ?? DEFAULT_TIMEOUT_MS);

      const data = await readJson<{ choices?: Array<{ message?: { content?: unknown } }> }>(res);
      const out = data.choices?.[0]?.message?.content;
      if (typeof out !== 'string' || !out.trim()) throw new ProviderError('BAD_RESPONSE', 'OpenAI returned no text.');
      return request.json ? stripJsonFence(out) : out;
    },
  };
}

export async function listOpenAiModels(root: string, deps: ProviderDeps = {}): Promise<string[]> {
  const apiKey = resolveOpenAiApiKey(root, deps.env ?? process.env);
  if (!apiKey) throw new ProviderError('NO_CREDENTIALS', 'OPENAI_API_KEY is not set.');
  const res = await send(deps.fetch ?? globalThis.fetch, `${BASE_URL}/models`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  }, DEFAULT_TIMEOUT_MS);
  const data = await readJson<{ data?: Array<{ id?: unknown }> }>(res);
  if (!Array.isArray(data.data)) throw new ProviderError('BAD_RESPONSE', 'OpenAI returned no model list.');
  return data.data.map((m) => m.id).filter((id): id is string => typeof id === 'string');
}
