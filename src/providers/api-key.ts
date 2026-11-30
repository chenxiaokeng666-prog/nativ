import { readApiKey, hasApiKey, CredentialStoreError, type CredentialDeps } from '../core/credential-store.js';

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

const STORE_NAMES: Partial<Record<NodeJS.Platform, string>> = {
  win32: 'Windows Credential Manager',
  darwin: 'macOS Keychain',
};

// Fixed text: names the store and the variable, never a value.
function unavailableError(provider: ApiProvider, deps: ApiKeyDeps): Error {
  const store = STORE_NAMES[deps.platform ?? process.platform] ?? 'Linux Secret Service';
  const error = new Error(
    `The ${store} is unavailable, so the saved key cannot be read. ` +
      `Fix the store or set ${VARIABLES[provider]}.`,
  );
  (error as Error & { code?: string }).code = 'CREDENTIAL_STORE_UNAVAILABLE';
  return error;
}

// Only an unavailable store is reported; any other failure counts as no entry.
function guarded<T>(provider: ApiProvider, deps: ApiKeyDeps, read: () => T, none: T): T {
  try {
    return read();
  } catch (error) {
    if (error instanceof CredentialStoreError && error.result === 'unavailable') {
      throw unavailableError(provider, deps);
    }
    return none;
  }
}

export function resolveApiKey(provider: ApiProvider, deps: ApiKeyDeps = {}): string | null {
  const fromVariable = fromEnv(provider, deps);
  if (fromVariable) return fromVariable;
  return guarded(provider, deps, () => readApiKey(provider, deps), null);
}

export function apiKeySource(provider: ApiProvider, deps: ApiKeyDeps = {}): ApiKeySource | null {
  if (fromEnv(provider, deps)) return 'nativ environment variable';
  const stored = guarded(provider, deps, () => hasApiKey(provider, deps), false);
  return stored ? 'system credential store' : null;
}
