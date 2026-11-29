/**
 * nativ · Provider adapter contract.
 *
 * Every LLM call made by nativ itself goes through a `Provider`. Adding a vendor means adding one
 * file in this directory and one entry in registry.ts; nothing outside src/providers/ changes.
 */

export const PROVIDER_FAMILIES = ['claude', 'openai', 'gemini', 'antigravity'] as const;
export type ProviderFamily = (typeof PROVIDER_FAMILIES)[number];

export const PROVIDER_IDS = [
  'claude-cli', 'claude-api', 'codex-cli', 'openai-api', 'gemini-cli', 'gemini-api',
  'antigravity-cli',
] as const;
export type CurrentProviderId = (typeof PROVIDER_IDS)[number];

/** Old id still found in config files and callers; read as gemini-api. */
export type LegacyProviderId = 'gemini';
export type ProviderId = CurrentProviderId | LegacyProviderId;

export const PROVIDER_FAMILY_OF: Record<ProviderId, ProviderFamily> = {
  gemini: 'gemini',
  'claude-cli': 'claude',
  'claude-api': 'claude',
  'codex-cli': 'openai',
  'openai-api': 'openai',
  'gemini-cli': 'gemini',
  'gemini-api': 'gemini',
  'antigravity-cli': 'antigravity',
};

export function providerFamily(id: ProviderId): ProviderFamily {
  return PROVIDER_FAMILY_OF[id];
}

/** Maps a configured id (including the legacy 'gemini') to a current id, or null when unknown. */
export function normalizeProviderId(value: unknown): CurrentProviderId | null {
  if (value === 'gemini') return 'gemini-api';
  return PROVIDER_IDS.find((id) => id === value) ?? null;
}

/** Roles a provider can be assigned to; the same list as the settings roles. */
export const PROVIDER_ROLES = [
  'architect', 'pm', 'worker', 'verifier', 'explorer', 'documenter', 'researcher', 'triage',
] as const;
export type ProviderRole = (typeof PROVIDER_ROLES)[number];

/** TRANSIENT: a network failure or a 5xx answer, worth retrying on the same provider after a short wait. */
export type ProviderErrorCode = 'NO_CREDENTIALS' | 'TIMEOUT' | 'RATE_LIMITED' | 'TRANSIENT' | 'BAD_RESPONSE' | 'NO_MODEL';

/** Typed failure so callers can fall through the provider chain without string matching. */
export class ProviderError extends Error {
  constructor(
    readonly code: ProviderErrorCode,
    message: string,
    /** For RATE_LIMITED: how long the provider asked us to wait, when it said. */
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export interface CompleteRequest {
  system?: string;
  prompt: string;
  /** Ask for a single JSON document; providers strip code fences from the reply. */
  json?: boolean;
  /** Overrides the provider's default model. */
  model?: string;
  /** Hard ceiling for the call. Defaults are provider-specific. */
  timeoutMs?: number;
}

export interface Provider {
  readonly id: ProviderId;
  readonly defaultModel: string;
  /** True when a call could plausibly succeed: a login, a binary on PATH, or an API key. Never reads the secret out. */
  hasCredentials(root: string): boolean;
  complete(request: CompleteRequest, root: string): Promise<string>;
}

export interface SpawnRequest {
  cwd: string;
  env: NodeJS.ProcessEnv;
  input: string;
  timeoutMs: number;
  /** Aborting kills the child; the spawn then resolves once it exits. */
  signal?: AbortSignal;
}

export interface SpawnResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  /** True when the executable could not be started at all (ENOENT). */
  notFound?: boolean;
}

/** Everything a provider touches outside the process, injectable so tests never hit a network or a real binary. */
export interface ProviderDeps {
  spawn?: (command: string, args: string[], request: SpawnRequest) => Promise<SpawnResult>;
  hasBinary?: (name: string) => boolean;
  fetch?: typeof fetch;
  env?: NodeJS.ProcessEnv;
  now?: () => number;
  /** Waits between retries; injectable so tests do not sleep. */
  sleep?: (ms: number) => Promise<void>;
}

/** Strips a surrounding ```json fence, which models add even when told not to. */
export function stripJsonFence(text: string): string {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i.exec(trimmed);
  return (fenced ? fenced[1] : trimmed).trim();
}
