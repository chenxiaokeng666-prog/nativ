import os from 'node:os';
import path from 'node:path';

export interface StateHomeInput {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  homedir?: string;
}

function requireDir(value: string, name: string): string {
  if (!path.isAbsolute(value)) {
    throw new Error(`${name} must be an absolute path, got "${value}"`);
  }
  return value;
}

function defaultHome(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, home: string): string {
  if (platform === 'win32') {
    const local = env.LOCALAPPDATA;
    if (!local) throw new Error('LOCALAPPDATA is not set; set NATIV_HOME to choose the nativ home');
    return path.join(requireDir(local, 'LOCALAPPDATA'), 'nativ');
  }
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'nativ');
  const xdg = env.XDG_DATA_HOME;
  const base = xdg ? requireDir(xdg, 'XDG_DATA_HOME') : path.join(home, '.local', 'share');
  return path.join(base, 'nativ');
}

/** The nativ home folder: NATIV_HOME, else the per-OS default. Only place that reads NATIV_HOME. */
export function resolveStateHome(input: StateHomeInput = {}): string {
  const env = input.env ?? process.env;
  const override = env.NATIV_HOME;
  if (override) return path.resolve(requireDir(override, 'NATIV_HOME'));
  const platform = input.platform ?? process.platform;
  return defaultHome(env, platform, input.homedir ?? os.homedir());
}
