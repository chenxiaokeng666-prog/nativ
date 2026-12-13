import { loadSettings, writeSettings } from '../../core/settings/load.js';
import { checkRoleModels, type AccessMap, type CatalogMap } from '../../core/settings/role-check.js';
import { isRecord, parseSettings, SETTINGS_DEFAULTS } from '../../core/settings/schema.js';
import { apiKeyVariable } from '../../providers/access.js';
import { apiKeySource, type ApiProvider } from '../../core/api-key.js';
import { listModelsSafe, type DiscoveryDeps } from '../../providers/discovery.js';
import { PROVIDER_IDS, providerFamily, type CurrentProviderId } from '../../providers/types.js';
import { HttpError } from '../http-utils.js';

const LABELS: Record<CurrentProviderId, string> = {
  'claude-cli': 'Claude CLI', 'claude-api': 'Claude API', 'codex-cli': 'Codex CLI',
  'openai-api': 'OpenAI API', 'gemini-cli': 'Gemini CLI', 'gemini-api': 'Gemini API',
  'antigravity-cli': 'Antigravity CLI',
};

export interface RouteReply {
  status: number;
  body: Record<string, unknown>;
}

function parseProviderFilter(value: unknown): CurrentProviderId | undefined {
  if (value === undefined) return undefined;
  if (PROVIDER_IDS.includes(value as CurrentProviderId)) return value as CurrentProviderId;
  throw new HttpError(400, 'VALIDATION_ERROR', `"provider" must be one of: ${PROVIDER_IDS.join(', ')}`);
}

// With `only`, the other providers keep their cached data.
async function loadAll(root: string, deps: DiscoveryDeps, only?: CurrentProviderId) {
  const ids = PROVIDER_IDS.map((id) => {
    const skip = only !== undefined && id !== only;
    return { id, idDeps: skip ? { ...deps, refresh: false, fresh: false } : deps };
  });
  const lists = await Promise.all(ids.map((x) => listModelsSafe(root, x.id, x.idDeps)));
  const access: AccessMap = {};
  const catalog: CatalogMap = {};
  ids.forEach((x, i) => {
    access[x.id] = lists[i]!.access;
    catalog[x.id] = lists[i]!;
  });
  return { access, catalog };
}

// Reads one provider only; the other six are not checked at all.
async function loadOne(root: string, deps: DiscoveryDeps, id: CurrentProviderId) {
  const list = await listModelsSafe(root, id, deps);
  return { access: { [id]: list.access } as AccessMap, catalog: { [id]: list } as CatalogMap };
}

type KeySource = 'environment' | 'store';

// Names where an API key comes from; never the key itself.
function keySourceOf(id: CurrentProviderId, deps: DiscoveryDeps): KeySource | undefined {
  if (!apiKeyVariable(id)) return undefined;
  const lookup = deps.keySource ?? apiKeySource;
  let source: string | null;
  try {
    source = lookup(id as ApiProvider, { env: deps.env });
  } catch (error) {
    if ((error as { code?: string }).code !== 'CREDENTIAL_STORE_UNAVAILABLE') throw error;
    return undefined;
  }
  if (source === 'nativ environment variable') return 'environment';
  if (source === 'system credential store') return 'store';
  return undefined;
}

/** GET /api/pipeline/providers and POST .../providers/refresh. Never carries a secret value. */
export async function handleProviders(
  root: string,
  refresh: boolean,
  deps: DiscoveryDeps = {},
  body: Record<string, unknown> = {},
  single = false,
) {
  const only = parseProviderFilter(body.provider);
  const runDeps = { ...deps, refresh, fresh: refresh };
  const all = single && only ? await loadOne(root, runDeps, only) : await loadAll(root, runDeps, only);
  const shown = single && only ? [only] : PROVIDER_IDS;
  const providers = shown.map((id) => {
    const list = all.catalog[id]!;
    const hidden = list.access.state === 'unreachable' && !list.failed;
    const state = hidden ? 'signed-out' : list.access.state;
    return {
      id,
      family: providerFamily(id),
      label: LABELS[id],
      via: list.access.via,
      state,
      expiresAt: list.access.expiresAt,
      keySource: keySourceOf(id, deps),
      models: list.models.map((m) => ({
        id: m.id, label: m.label, efforts: m.efforts, tier: m.tier, locked: list.locked || !!m.locked,
      })),
      fetchedAt: list.fetchedAt,
      error: list.failed ? list.listError : undefined,
    };
  });
  return { ok: true, providers };
}

/** GET /api/pipeline/settings, without the provider check (issues stay empty). */
export function handleSettings(root: string) {
  return { ok: true, settings: loadSettings(root), defaults: SETTINGS_DEFAULTS, issues: [] };
}

/** GET /api/pipeline/settings with locked-model issues; the server should await this. */
export async function handleSettingsChecked(root: string, deps: DiscoveryDeps = {}) {
  const settings = loadSettings(root);
  const { access, catalog } = await loadAll(root, deps);
  const issues = checkRoleModels(settings, access, catalog);
  return { ok: true, settings, defaults: SETTINGS_DEFAULTS, issues };
}

function merge(base: Record<string, unknown>, patch: Record<string, unknown>) {
  const out = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    const current = out[key];
    out[key] = isRecord(value) && isRecord(current) ? merge(current, value) : value;
  }
  return out;
}

/** PUT /api/pipeline/settings: the key check happens in the caller. */
export async function handleSettingsSave(
  root: string,
  body: Record<string, unknown>,
  deps: DiscoveryDeps = {},
): Promise<RouteReply> {
  const patch = body.settings;
  if (!isRecord(patch)) throw new HttpError(400, 'VALIDATION_ERROR', '"settings" must be an object');
  let next;
  try {
    const current = loadSettings(root) as unknown as Record<string, unknown>;
    next = parseSettings(merge(current, patch));
  } catch (err) {
    throw new HttpError(400, 'VALIDATION_ERROR', (err as Error).message);
  }
  const { access, catalog } = await loadAll(root, deps);
  const changed = isRecord(patch.roles) ? Object.keys(patch.roles) : [];
  const issues = checkRoleModels(next, access, catalog).filter((i) => changed.includes(i.role));
  if (issues.length > 0) {
    const error = `Fix ${issues.length} locked model${issues.length === 1 ? '' : 's'} to save`;
    return { status: 400, body: { ok: false, error, code: 'LOCKED_MODEL', issues } };
  }
  return { status: 200, body: { ok: true, settings: writeSettings(root, patch) } };
}
