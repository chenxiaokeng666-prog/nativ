/** Provider ids, families, roles and model shapes, kept low so core can import them. */
import { rolesOfKind } from '../../modules/state/index.js';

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
export type ProviderRole =
  'architect' | 'pm' | 'worker' | 'verifier' | 'explorer' | 'documenter' | 'researcher' | 'triage';
export const PROVIDER_ROLES = rolesOfKind('harness') as ProviderRole[];

export type ModelSource = 'cli' | 'api' | 'cache' | 'prices';

export interface DiscoveredModel {
  id: string;
  label: string;
  /** Effort levels the model supports, or null when it takes none. */
  efforts: string[] | null;
  tier: number | null;
  locked?: boolean;
}
