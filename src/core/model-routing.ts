/**
 * Resolves the provider, model and effort a task runs with, from the role settings.
 * A role with no model resolves to null: the provider CLI then uses its own default.
 */
import { loadSettings } from './settings/load.js';
import type { Effort, SettingsRole } from './settings/schema.js';
import type { DiscoveredModel } from './settings/provider-ids.js';
import type { MasterPlanTask } from '../scanner/types.js';

export interface ResolvedRole {
  provider: string;
  model: string | null;
  effort: Effort | null;
  /** True when the model was raised above the configured one for a complex task. */
  stronger: boolean;
}

export type RoutedTask = Pick<MasterPlanTask, 'complexity'> & { assignedSubagent?: string };

/** The role a task runs as: documenter tasks use the documenter, all others the worker. */
export function roleForTask(task: RoutedTask): SettingsRole {
  return task.assignedSubagent === 'documenter' ? 'documenter' : 'worker';
}

function tierOf(models: DiscoveredModel[], id: string | null): number {
  const found = models.find((model) => model.id === id);
  return found?.tier ?? -1;
}

function strongestUnlocked(models: DiscoveredModel[]): DiscoveredModel | null {
  let best: DiscoveredModel | null = null;
  for (const model of models) {
    if (model.locked || model.tier === null) continue;
    if (!best || model.tier > (best.tier ?? -1)) best = model;
  }
  return best;
}

/**
 * Settings for the task's role. `models` is the provider's catalog; it is only needed to
 * raise a complex task to a stronger model when routing.allowStrongerModel is on.
 */
export function resolveRole(
  root: string,
  role: SettingsRole,
  task: RoutedTask = {},
  models: DiscoveredModel[] = [],
): ResolvedRole {
  const settings = loadSettings(root);
  const { provider, model, effort } = settings.roles[role];
  const resolved: ResolvedRole = { provider, model, effort, stronger: false };
  if (task.complexity !== 'complex' || !settings.routing.allowStrongerModel) return resolved;
  const top = strongestUnlocked(models);
  if (!top || top.tier === null || top.tier <= tierOf(models, model)) return resolved;
  return { ...resolved, model: top.id, stronger: true };
}

/** Helpers and sub-agents of a worker always run with the worker's own settings. */
export function resolveHelperRole(worker: ResolvedRole): ResolvedRole {
  return { ...worker };
}

/** The task's configured model, or null when its role has none. Never invents a model. */
export function resolveWorkerModel(root: string, task: RoutedTask): string | null {
  return resolveRole(root, roleForTask(task), task).model;
}
