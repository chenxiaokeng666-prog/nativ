import type { AccessResult, AccessState } from '../../providers/access.js';
import type { ModelList } from '../../providers/discovery.js';
import { providerFamily, normalizeProviderId, type CurrentProviderId } from '../../providers/types.js';
import { ROLES, type Settings, type SettingsRole } from './schema.js';

export interface RoleFallback {
  provider: CurrentProviderId;
  model: string;
}

export interface RoleIssue {
  role: SettingsRole;
  model: string;
  provider: string;
  message: string;
  fallback: RoleFallback | null;
  helpUrl: string;
}

export type AccessMap = Partial<Record<CurrentProviderId, AccessResult>>;
export type CatalogMap = Partial<Record<CurrentProviderId, ModelList>>;

const FAMILY_LABELS = {
  claude: 'Claude', openai: 'OpenAI', gemini: 'Gemini', antigravity: 'Antigravity',
};

function isLocked(id: CurrentProviderId | null, access: AccessMap): boolean {
  if (!id) return false;
  const state = access[id]?.state;
  // No result or an unreachable check means "could not check", not locked.
  if (!state || state === 'unreachable') return false;
  return state !== 'connected';
}

function isConnected(id: CurrentProviderId | null, access: AccessMap): id is CurrentProviderId {
  return id !== null && access[id]?.state === 'connected';
}

function pickFallback(
  settings: Settings,
  access: AccessMap,
  catalog: CatalogMap,
  family: string,
): RoleFallback | null {
  const used: RoleFallback[] = [];
  for (const role of ROLES) {
    const { provider, model } = settings.roles[role];
    const id = normalizeProviderId(provider);
    if (model && isConnected(id, access)) used.push({ provider: id, model });
  }
  const sameFamily = used.find((u) => providerFamily(u.provider) === family);
  if (sameFamily ?? used[0]) return sameFamily ?? used[0];
  for (const [id, list] of Object.entries(catalog) as [CurrentProviderId, ModelList][]) {
    if (!isConnected(id, access)) continue;
    const model = list.models.find((m) => !m.locked);
    if (model) return { provider: id, model: model.id };
  }
  return null;
}

function reasonFor(role: SettingsRole, label: string, state: AccessState | undefined): string {
  const cantRun = `so the ${role} can't run on it.`;
  if (state === 'expired') return `Your ${label} sign-in expired, ${cantRun}`;
  if (state === 'not-installed') return `The ${label} CLI isn't installed on this machine, ${cantRun}`;
  return `nativ found no ${label} subscription or API key on this machine, ${cantRun}`;
}

function messageFor(role: SettingsRole, model: string | null, label: string, state: AccessState | undefined): string {
  const reason = reasonFor(role, label, state);
  if (!model) return `The ${role} can't run: ${reason}`;
  return `You can't use ${model}. ${reason}`;
}

/** One issue per role whose provider has no access, including roles with no model set. */
export function checkRoleModels(
  settings: Settings,
  access: AccessMap,
  catalog: CatalogMap,
): RoleIssue[] {
  const issues: RoleIssue[] = [];
  for (const role of ROLES) {
    const { provider, model } = settings.roles[role];
    const id = normalizeProviderId(provider);
    if (!id || !isLocked(id, access)) continue;
    const family = providerFamily(id);
    const label = FAMILY_LABELS[family];
    issues.push({
      role,
      model: model ?? '',
      provider: id,
      message: messageFor(role, model, label, access[id]?.state),
      fallback: pickFallback(settings, access, catalog, family),
      helpUrl: `docs/provider-clis.md#${family}-access`,
    });
  }
  return issues;
}
