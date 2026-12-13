import { raiseCard, type AttentionCard } from '../../core/attention.js';
import { checkRoleModels, type AccessMap, type CatalogMap } from '../../core/settings/role-check.js';
import type { Settings, SettingsRole } from '../../core/settings/schema.js';
import { normalizeProviderId, type CurrentProviderId } from '../../providers/types.js';
import { antigravityCliLauncher } from './antigravity-cli.js';
import { claudeApiLauncher } from './claude-api.js';
import { claudeCliLauncher } from './claude-cli.js';
import { createCodexLauncher } from './codex-cli.js';
import { geminiApiLauncher } from './gemini-api.js';
import { geminiCliLauncher } from './gemini-cli.js';
import { openAiApiLauncher } from './openai-api.js';
import type { AgentLauncher } from './types.js';

export interface SelectDeps {
  /** Same Codex hook trust check nativ doctor reports. */
  isTrusted: (cwd: string) => boolean;
}

export type Selection =
  | { ok: true; launcher: AgentLauncher }
  | { ok: false; code: 'LOCKED_MODEL' | 'NO_PROVIDER'; message: string; card: AttentionCard | null };

export interface SelectInput {
  root: string;
  settings: Settings;
  role: SettingsRole;
  access: AccessMap;
  catalog: CatalogMap;
  deps: SelectDeps;
  runId?: string;
  taskId?: string;
}

function launcherFor(id: CurrentProviderId, deps: SelectDeps): AgentLauncher {
  const byId: Record<CurrentProviderId, () => AgentLauncher> = {
    'claude-cli': () => claudeCliLauncher,
    'claude-api': () => claudeApiLauncher,
    'codex-cli': () => createCodexLauncher({ isTrusted: deps.isTrusted }),
    'openai-api': () => openAiApiLauncher,
    'gemini-cli': () => geminiCliLauncher,
    'gemini-api': () => geminiApiLauncher,
    'antigravity-cli': () => antigravityCliLauncher,
  };
  return byId[id]();
}

/** Picks the launcher from roles.<role>.provider; a locked model never spawns and raises a card. */
export function selectLauncher(input: SelectInput): Selection {
  const { root, settings, role, access, catalog, deps } = input;
  const { provider, model } = settings.roles[role];
  const id = normalizeProviderId(provider);
  if (!id) {
    return { ok: false, code: 'NO_PROVIDER', message: `The ${role} has no provider set.`, card: null };
  }
  const issue = checkRoleModels(settings, access, catalog).find((i) => i.role === role);
  if (!issue) return { ok: true, launcher: launcherFor(id, deps) };
  const card = raiseCard(root, {
    kind: 'locked_model',
    provider: id,
    model: model ?? null,
    roles: [role],
    runIds: input.runId ? [input.runId] : [],
    taskIds: input.taskId ? [input.taskId] : [],
    message: issue.message,
    actions: [
      { id: 'sign_in', label: 'Sign in', recommended: !issue.fallback },
      { id: 'use_fallback', label: 'Use another model', recommended: Boolean(issue.fallback) },
    ],
  });
  return { ok: false, code: 'LOCKED_MODEL', message: issue.message, card };
}
