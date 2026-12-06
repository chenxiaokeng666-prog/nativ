// The one writer of the project config (.nativ/config.json): every change runs under its file lock.
import { mutateJsonFileSync, resolveState, statePath } from '../state/index.js';

export type ProjectConfig = Record<string, unknown>;

export function projectConfigPath(root: string): string {
  return statePath(resolveState(root), 'config');
}

/** Applies `mutate` to the config under the lock and writes it back atomically. */
export function mutateProjectConfig(root: string, mutate: (config: ProjectConfig) => void): void {
  mutateJsonFileSync<ProjectConfig>(projectConfigPath(root), mutate);
}
