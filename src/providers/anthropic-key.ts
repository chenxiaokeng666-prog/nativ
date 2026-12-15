import type { CredentialDeps } from '../core/credential-store.js';
import { resolveApiKey, type ApiProvider } from './api-key.js';
import type { ProviderDeps } from './types.js';

/** Provider deps plus an injectable credential store, so tests never touch a real one. */
export interface KeyedProviderDeps extends ProviderDeps {
  credentials?: CredentialDeps;
}

export function noKeyMessage(provider: ApiProvider): string {
  const family = { 'claude-api': 'ANTHROPIC', 'openai-api': 'OPENAI', 'gemini-api': 'GEMINI' }[provider];
  return `No nativ key for ${provider}. Set NATIV_${family}_API_KEY.`;
}

/** Resolves nativ's own key (NATIV_ variable, then the store); generic names are never read. */
export function resolveProviderKey(
  provider: ApiProvider,
  deps: KeyedProviderDeps = {},
  env: NodeJS.ProcessEnv = deps.env ?? process.env,
): string | null {
  const key = resolveApiKey(provider, { ...deps.credentials, env });
  return key && key.trim() ? key.trim() : null;
}

/**
 * True when nativ holds a key for the provider. An unreadable store counts as no key, because this is a
 * probe: doctor and the provider chain must go on, and access checks report the store itself.
 */
export function hasProviderKey(provider: ApiProvider, deps: KeyedProviderDeps = {}): boolean {
  try {
    return resolveProviderKey(provider, deps) !== null;
  } catch (error) {
    if ((error as { code?: string }).code === 'CREDENTIAL_STORE_UNAVAILABLE') return false;
    throw error;
  }
}

/** Kept for callers that only need the Claude key; the root is no longer read. */
export function resolveAnthropicApiKey(_root: string, env: NodeJS.ProcessEnv = process.env): string | null {
  return resolveProviderKey('claude-api', {}, env);
}
