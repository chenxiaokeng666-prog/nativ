import { listCards, resolveCard, type AttentionCard } from '../../core/attention.js';
import { loadSettings, writeSettings } from '../../core/settings/load.js';
import { checkRoleModels, type AccessMap, type CatalogMap } from '../../core/settings/role-check.js';
import { ROLES, type Settings, type SettingsRole } from '../../core/settings/schema.js';
import { listModels, type DiscoveryDeps } from '../../providers/discovery.js';
import {
  PROVIDER_IDS, normalizeProviderId, providerFamily, type CurrentProviderId,
} from '../../providers/types.js';
import { SupervisorError } from '../../runner/types.js';
import { HttpError } from '../http-utils.js';

export interface Resumer {
  resume(taskId: string): Promise<unknown>;
}

const SIGN_IN: Record<string, string> = {
  claude: 'claude /login', openai: 'codex login', gemini: 'gemini', antigravity: 'agy',
};

function isRole(value: string): value is SettingsRole {
  return (ROLES as readonly string[]).includes(value);
}

/** GET /api/pipeline/attention: open needs-you cards; read-only. */
export function handleAttention(root: string) {
  return { ok: true, cards: listCards(root) };
}

function findCard(root: string, body: Record<string, unknown>): AttentionCard {
  const id = body.cardId;
  if (typeof id !== 'string' || id === '') {
    throw new HttpError(400, 'VALIDATION_ERROR', 'cardId is required');
  }
  const card = listCards(root).find((c) => c.id === id);
  if (!card) throw new HttpError(400, 'CARD_NOT_FOUND', `No open attention card: ${id}`);
  return card;
}

// A task that is no longer paused was already resumed; any other failure surfaces.
async function resumeTasks(supervisor: Resumer, taskIds: string[]): Promise<number> {
  let resumed = 0;
  for (const taskId of taskIds) {
    try {
      await supervisor.resume(taskId);
      resumed++;
    } catch (err) {
      if (err instanceof SupervisorError && err.code === 'TASK_NOT_PAUSED') continue;
      throw err;
    }
  }
  return resumed;
}

function signIn(card: AttentionCard) {
  const provider = normalizeProviderId(card.provider);
  const command = provider ? SIGN_IN[providerFamily(provider)] : undefined;
  const hint = command ? `Run \`${command}\` in a terminal, then come back.` : 'Sign in with the provider CLI.';
  return { card, message: hint };
}

// Same check the settings save runs, limited to the roles being moved.
async function refuseLocked(
  root: string, settings: Settings, roles: Record<string, unknown>, deps: DiscoveryDeps,
) {
  const next = { ...settings, roles: { ...settings.roles, ...roles } } as Settings;
  const { access, catalog } = await loadAll(root, deps);
  const issues = checkRoleModels(next, access, catalog).filter((i) => i.role in roles);
  if (issues.length === 0) return;
  throw new HttpError(400, 'LOCKED_MODEL', issues[0].message);
}

async function moveProvider(
  root: string, card: AttentionCard, body: Record<string, unknown>, sup: Resumer, deps: DiscoveryDeps,
) {
  const target = normalizeProviderId(body.provider);
  if (!target) throw new HttpError(400, 'VALIDATION_ERROR', 'provider must be a known provider id');
  if (card.kind !== 'provider_auth' || card.roles.length === 0) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'This card has no agents to move');
  }
  const settings = loadSettings(root);
  const donor = Object.values(settings.roles).find((r) => r.provider === target);
  const roles: Record<string, unknown> = {};
  for (const role of card.roles.filter(isRole)) {
    roles[role] = { provider: target, model: donor?.model ?? null, effort: donor?.effort ?? null };
  }
  await refuseLocked(root, settings, roles, deps);
  writeSettings(root, { roles });
  const resumed = await resumeTasks(sup, card.taskIds);
  const done = resolveCard(root, card.id);
  return { card: done, message: `Moved ${card.roles.join(', ')} to ${target}; resumed ${resumed}.` };
}

async function loadAll(root: string, deps: DiscoveryDeps) {
  const access: AccessMap = {};
  const catalog: CatalogMap = {};
  for (const id of PROVIDER_IDS as readonly CurrentProviderId[]) {
    const list = await listModels(root, id, deps);
    access[id] = list.access;
    catalog[id] = list;
  }
  return { access, catalog };
}

async function useFallback(root: string, card: AttentionCard, sup: Resumer, deps: DiscoveryDeps) {
  const settings = loadSettings(root);
  const { access, catalog } = await loadAll(root, deps);
  const issues = checkRoleModels(settings, access, catalog).filter((i) => card.roles.includes(i.role));
  const roles: Record<string, unknown> = {};
  for (const issue of issues) {
    if (!issue.fallback) continue;
    roles[issue.role] = { provider: issue.fallback.provider, model: issue.fallback.model };
  }
  if (Object.keys(roles).length === 0) {
    throw new HttpError(400, 'NO_FALLBACK', 'nativ found no model to use instead');
  }
  writeSettings(root, { roles });
  const resumed = await resumeTasks(sup, card.taskIds);
  const done = resolveCard(root, card.id);
  return { card: done, message: `Switched ${Object.keys(roles).join(', ')}; resumed ${resumed}.` };
}

/** POST /api/pipeline/attention/act: the key check happens in the caller. */
export async function handleAttentionAct(
  root: string, body: Record<string, unknown>, supervisor: Resumer, deps: DiscoveryDeps = {},
) {
  const card = findCard(root, body);
  if (body.action === 'sign_in') return { ok: true, ...signIn(card) };
  if (body.action === 'move_provider') {
    return { ok: true, ...(await moveProvider(root, card, body, supervisor, deps)) };
  }
  if (body.action === 'use_fallback') {
    return { ok: true, ...(await useFallback(root, card, supervisor, deps)) };
  }
  throw new HttpError(400, 'VALIDATION_ERROR', 'action must be sign_in, move_provider or use_fallback');
}
