import os from 'node:os';
import path from 'node:path';
import { resolveAssetDir, resolvePluginsRoot } from '../../modules/state/index.js';
import { installedPluginSkillDirs } from './discover.js';

// The plugin this install ships, then the installed plugins' skills folders.
export function pluginSkillDirs(homeDir: string = os.homedir(), projectRoot?: string): string[] {
  const bundled = path.join(resolveAssetDir(import.meta.url, 'plugin'), 'skills');
  const root = resolvePluginsRoot(process.env, homeDir);
  return [bundled, ...installedPluginSkillDirs(root, projectRoot)];
}
