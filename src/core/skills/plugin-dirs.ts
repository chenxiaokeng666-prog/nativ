import os from 'node:os';
import path from 'node:path';
import { resolveAssetDir } from '../../modules/state/index.js';
import { installedPluginSkillDirs } from './discover.js';

// The plugin this install ships, then the installed plugins' skills folders.
export function pluginSkillDirs(homeDir: string = os.homedir()): string[] {
  const bundled = path.join(resolveAssetDir(import.meta.url, 'plugin'), 'skills');
  const installed = installedPluginSkillDirs(homeDir, process.env.CLAUDE_PLUGIN_CACHE_DIR);
  return [bundled, ...installed];
}
