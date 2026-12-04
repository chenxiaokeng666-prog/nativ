import fs from 'node:fs';
import path from 'node:path';
import { loadModelPrices, resolveModelEfforts, resolveModelTier } from '../core/prices.js';
import { checkAccess, type AccessDeps, type AccessResult } from './access.js';
import { listAntigravityModels } from './antigravity-cli.js';
import { listClaudeApiModelDetails } from './claude-api.js';
import { listCodexModelDetails } from './codex-cli.js';
import { listGeminiApiModels } from './gemini.js';
import { listGeminiCliModels } from './gemini-cli.js';
import { listOpenAiModels } from './openai-api.js';
import { providerFamily, ProviderError, type CurrentProviderId } from './types.js';

const TTL_MS = 24 * 60 * 60 * 1000;

export type ModelSource = 'cli' | 'api' | 'cache' | 'prices';

export interface DiscoveredModel {
  id: string;
  label: string;
  /** Effort levels the model supports, or null when it takes none. */
  efforts: string[] | null;
  tier: number | null;
  locked?: boolean;
}

export interface ModelList {
  models: DiscoveredModel[];
  source: ModelSource;
  fetchedAt: string;
  access: AccessResult;
  locked: boolean;
  /** Why the live listing failed (error code and plain reason, never a key). */
  listError?: string;
}

export interface DiscoveryDeps extends AccessDeps {
  /** Bypasses the cache. */
  refresh?: boolean;
}

type RawModel = Omit<DiscoveredModel, 'tier'>;

interface Fetched {
  models: RawModel[];
  source: 'cli' | 'api';
}

interface CacheEntry {
  fetchedAt: string;
  models: DiscoveredModel[];
}

type Cache = Partial<Record<CurrentProviderId, CacheEntry>>;

function cachePath(root: string): string {
  return path.join(root, '.nativ', 'models-cache.json');
}

function readCache(root: string): Cache {
  const file = cachePath(root);
  if (!fs.existsSync(file)) return {};
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8')) as Cache;
  } catch {
    return {};
  }
}

function writeCache(root: string, cache: Cache): void {
  fs.mkdirSync(path.dirname(cachePath(root)), { recursive: true });
  fs.writeFileSync(cachePath(root), JSON.stringify(cache, null, 2));
}

function plain(ids: string[]): RawModel[] {
  return ids.map((id) => ({ id, label: id, efforts: null }));
}

/** Asks the provider itself; null means it has no list command, so the price file is the source. */
async function fetchModels(
  root: string,
  id: CurrentProviderId,
  deps: DiscoveryDeps,
): Promise<Fetched | null> {
  if (id === 'codex-cli') {
    const found = await listCodexModelDetails(deps);
    return { models: found.map((m) => ({ id: m.id, label: m.id, efforts: m.efforts })), source: 'cli' };
  }
  if (id === 'openai-api') {
    return { models: plain(await listOpenAiModels(root, deps)), source: 'api' };
  }
  if (id === 'claude-api') {
    const found = await listClaudeApiModelDetails(root, deps);
    return { models: found.map((m) => ({ ...m, label: m.id })), source: 'api' };
  }
  if (id === 'gemini-api') {
    return { models: plain(await listGeminiApiModels(root, deps)), source: 'api' };
  }
  if (id === 'gemini-cli') return { models: plain(listGeminiCliModels()), source: 'cli' };
  if (id === 'antigravity-cli') {
    const found = await listAntigravityModels(deps);
    const models = found.map((m) => ({
      id: m.base,
      label: m.label,
      efforts: m.efforts.length > 0 ? m.efforts : null,
    }));
    return { models, source: 'cli' };
  }
  return null;
}

/** Provider efforts win; the data-file family rules only fill a gap. */
function withRules(root: string, models: RawModel[]): DiscoveredModel[] {
  return models.map((m) => ({
    ...m,
    efforts: m.efforts ?? resolveModelEfforts(m.id, root),
    tier: resolveModelTier(m.id, root),
  }));
}

function priceModels(root: string, id: CurrentProviderId): DiscoveredModel[] {
  const family = providerFamily(id);
  return Object.entries(loadModelPrices(root))
    .filter(([, price]) => price.family === family)
    .map(([modelId]) => ({
      id: modelId,
      label: modelId,
      efforts: resolveModelEfforts(modelId, root),
      tier: resolveModelTier(modelId, root),
    }));
}

function lockAll(models: DiscoveredModel[], locked: boolean): DiscoveredModel[] {
  if (!locked) return models;
  return models.map((m) => ({ ...m, locked: true }));
}

function fallback(
  root: string,
  id: CurrentProviderId,
  access: AccessResult,
  locked: boolean,
  now: number,
): ModelList {
  const hit = readCache(root)[id];
  if (hit) {
    const models = lockAll(withRules(root, hit.models), locked);
    return { models, source: 'cache', fetchedAt: hit.fetchedAt, access, locked };
  }
  const models = lockAll(priceModels(root, id), locked);
  const fetchedAt = new Date(now).toISOString();
  return { models, source: 'prices', fetchedAt, access, locked };
}

/** Lists the models a provider offers; locked providers show cached or price-file models. */
export async function listModels(
  root: string,
  id: CurrentProviderId,
  deps: DiscoveryDeps = {},
): Promise<ModelList> {
  const now = (deps.now ?? Date.now)();
  const access = await checkAccess(root, id, deps);
  if (access.state !== 'connected') return fallback(root, id, access, true, now);

  const cache = readCache(root);
  const hit = cache[id];
  if (!deps.refresh && hit && now - Date.parse(hit.fetchedAt) < TTL_MS) {
    const models = withRules(root, hit.models);
    return { models, source: 'cache', fetchedAt: hit.fetchedAt, access, locked: false };
  }
  let fetched: Fetched | null;
  try {
    fetched = await fetchModels(root, id, deps);
  } catch (err) {
    // A failed list must not hide the provider; show what we last knew, and why.
    const code = err instanceof ProviderError ? err.code : 'UNKNOWN';
    const listError = `${code} - ${err instanceof ProviderError ? err.message : 'listing failed'}`;
    const rejected = code === 'NO_CREDENTIALS' && id.endsWith('-api');
    const seen: AccessResult = rejected ? { ...access, state: 'signed-out' } : access;
    const kept = fallback(root, id, seen, false, now);
    // A failed API listing shows no models, so none is mistaken for a live result.
    if (id.endsWith('-api')) return { ...kept, models: [], listError };
    return { ...kept, listError };
  }
  const fetchedAt = new Date(now).toISOString();
  if (fetched === null) {
    return { models: priceModels(root, id), source: 'prices', fetchedAt, access, locked: false };
  }
  if (fetched.models.length === 0) {
    const models = id.endsWith('-api') ? [] : priceModels(root, id);
    const listError = 'EMPTY - the provider returned no models';
    return { models, source: 'prices', fetchedAt, access, locked: false, listError };
  }
  const models = withRules(root, fetched.models);
  cache[id] = { fetchedAt, models };
  writeCache(root, cache);
  return { models, source: fetched.source, fetchedAt, access, locked: false };
}
