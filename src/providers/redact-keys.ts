import { loadEnvFiles } from '../db/env-parser.js';
import { resolveApiKey, type ApiKeyDeps, type ApiProvider } from './api-key.js';

// Values to mask in prompts that leave the machine. Read for masking only, never used to call a provider.

const PROVIDERS: ApiProvider[] = ['claude-api', 'openai-api', 'gemini-api'];
const GENERIC_NAMES = ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY'];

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

function genericKeys(root: string, env: Record<string, string | undefined>): string[] {
  const files = loadEnvFiles(root);
  const keys: string[] = [];
  for (const name of GENERIC_NAMES) {
    const value = (files[name] || env[name] || '').trim();
    if (value) keys.push(value);
  }
  return keys;
}

// Same names as the resolver's environment lookup.
const NATIV_NAMES = ['NATIV_ANTHROPIC_API_KEY', 'NATIV_OPENAI_API_KEY', 'NATIV_GEMINI_API_KEY'];

function nativEnvKeys(env: Record<string, string | undefined>): string[] {
  const keys: string[] = [];
  for (const name of NATIV_NAMES) {
    const value = (env[name] || '').trim();
    if (value) keys.push(value);
  }
  return keys;
}

// For local logs: never opens the credential store.
export function localSecretsToRedact(
  root: string,
  env: Record<string, string | undefined> = process.env,
): string[] {
  return [...new Set([...nativEnvKeys(env), ...genericKeys(root, env)])];
}

export function secretsToRedact(root: string, deps: ApiKeyDeps = {}): string[] {
  const env = deps.env ?? process.env;
  const all = [...nativKeys(deps), ...localSecretsToRedact(root, env)];
  return [...new Set(all)];
}
