import { localSecretsToRedact } from '../core/redact.js';
import { resolveApiKey, type ApiKeyDeps, type ApiProvider } from './api-key.js';

// Values to mask in prompts that leave the machine. Read for masking only, never used to call a provider.

const PROVIDERS: ApiProvider[] = ['claude-api', 'openai-api', 'gemini-api'];

function nativKeys(deps: ApiKeyDeps): string[] {
  const keys: string[] = [];
  for (const provider of PROVIDERS) {
    try {
      const key = resolveApiKey(provider, deps);
      if (key) keys.push(key);
    } catch {
      // An unavailable store holds nothing to mask here.
    }
  }
  return keys;
}

export { localSecretsToRedact };

export function secretsToRedact(root: string, deps: ApiKeyDeps = {}): string[] {
  const env = deps.env ?? process.env;
  const all = [...nativKeys(deps), ...localSecretsToRedact(root, env)];
  return [...new Set(all)];
}
