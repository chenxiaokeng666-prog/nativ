import { loadSettings } from '../core/settings/load.js';
import { resolveRole, roleForTask, type ResolvedRole, type RoutedTask } from '../core/model-routing.js';
import { listModels } from '../providers/discovery.js';
import type { CurrentProviderId } from '../providers/types.js';

/** Same as resolveRole, loading the provider catalog first when a stronger model may apply. */
export async function resolveTaskRole(root: string, task: RoutedTask): Promise<ResolvedRole> {
  const role = roleForTask(task);
  const first = resolveRole(root, role, task);
  const wantsStronger = task.complexity === 'complex' && loadSettings(root).routing.allowStrongerModel;
  if (!wantsStronger) return first;
  const list = await listModels(root, first.provider as CurrentProviderId);
  return resolveRole(root, role, task, list.models);
}
