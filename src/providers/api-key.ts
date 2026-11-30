import { readApiKey, hasApiKey, type CredentialDeps } from '../core/credential-store.js';

// One resolver for API keys: the NATIV_ variable, then the system store.
// The generic names (ANTHROPIC_API_KEY and friends) are never read.

export type ApiProvider = 'claude-api' | 'openai-api' | 'gemini-api';

export interface ApiKeyDeps extends CredentialDeps {
  env?: Record<string, string | undefined>;
}

export type ApiKeySource = 'nativ environment variable' | 'system credential store';

const VARIABLES: Record<ApiProvider, string> = {
  'claude-api': 'NATIV_ANTHROPIC_API_KEY',
  'openai-api': 'NATIV_OPENAI_API_KEY',
  'gemini-api': 'NATIV_GEMINI_API_KEY',
};

function fromEnv(provider: ApiProvider, deps: ApiKeyDeps): string | null {
  const env = deps.env ?? process.env;
  const value = env[VARIABLES[provider]];
  return value ? value : null;
}

// A store failure counts as signed out; the error text is never passed on.
export function resolveApiKey(provider: ApiProvider, deps: ApiKeyDeps = {}): string | null {
  const fromVariable = fromEnv(provider, deps);
  if (fromVariable) return fromVariable;
  try {
    return readApiKey(provider, deps);
  } catch {
    return null;
  }
}

export function apiKeySource(provider: ApiProvider, deps: ApiKeyDeps = {}): ApiKeySource | null {
  if (fromEnv(provider, deps)) return 'nativ environment variable';
  try {
    return hasApiKey(provider, deps) ? 'system credential store' : null;
  } catch {
    return null;
  }
}
