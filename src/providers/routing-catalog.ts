// Maps the cached provider model list to the catalog the routing pick is checked against.
import { listModelsSafe, type DiscoveryDeps } from './discovery.js';
import type { CurrentProviderId } from './types.js';

interface ProviderCatalog { models: { id: string; locked?: boolean }[]; locked: boolean }

/** A failed or locked list is reported locked, so the pick is not trusted and the model stays. */
export function catalogFor(root: string, deps: DiscoveryDeps = {}) {
  return async (provider: string): Promise<ProviderCatalog> => {
    const list = await listModelsSafe(root, provider as CurrentProviderId, deps);
    const models = list.models.map((m) => ({ id: m.id, locked: m.locked }));
    return { models, locked: list.locked || Boolean(list.failed) };
  };
}
