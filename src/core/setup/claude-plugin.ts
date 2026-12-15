import fs from 'node:fs';
import { parseJsonLoose } from '../../modules/state/index.js';
import { isObject } from './config-merger.js';
import { userSettingsPath } from './user-settings.js';

/** True when the user's Claude settings under `home` (read only) enable a nativ plugin. */
export function pluginInstalled(home: string): boolean {
  const file = userSettingsPath(home);
  if (!fs.existsSync(file)) return false;
  let settings: unknown;
  try {
    settings = parseJsonLoose(fs.readFileSync(file, 'utf8'));
  } catch {
    // A settings file that cannot be read or parsed proves no plugin, so the install step still shows.
    return false;
  }
  if (!isObject(settings) || !isObject(settings.enabledPlugins)) return false;
  const plugins = Object.entries(settings.enabledPlugins);
  return plugins.some(([name, on]) => name.startsWith('nativ@') && on !== false);
}
