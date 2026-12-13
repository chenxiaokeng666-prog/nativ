import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface InstalledPlugin {
  id: string;
  scope: string;
  installPath: string;
  version?: string;
  projectPath?: string;
}

export interface CachedPluginDir {
  marketplace: string;
  plugin: string;
  dir: string;
}

type Vars = Record<string, string | undefined>;

/** Plugins root: the cache variable, else the config dir's plugins, else ~/.claude/plugins. */
export function resolvePluginsRoot(vars: Vars = process.env, homeDir: string = os.homedir()): string {
  if (vars.CLAUDE_CODE_PLUGIN_CACHE_DIR) return path.resolve(vars.CLAUDE_CODE_PLUGIN_CACHE_DIR);
  if (vars.CLAUDE_CONFIG_DIR) return path.join(path.resolve(vars.CLAUDE_CONFIG_DIR), 'plugins');
  return path.join(homeDir, '.claude', 'plugins');
}

function toRecord(id: string, raw: unknown): InstalledPlugin | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.scope !== 'string' || typeof r.installPath !== 'string') return null;
  const rec: InstalledPlugin = { id, scope: r.scope, installPath: r.installPath };
  if (typeof r.version === 'string') rec.version = r.version;
  if (typeof r.projectPath === 'string') rec.projectPath = r.projectPath;
  return rec;
}

function readRecordFile(file: string): unknown {
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null; // the file is Claude Code's and undocumented: a bad one means no records
  }
}

/** Every valid install record, read only. A missing or malformed file gives []. */
export function readInstalledPlugins(pluginsRoot: string): InstalledPlugin[] {
  const data = readRecordFile(path.join(pluginsRoot, 'installed_plugins.json')) as {
    plugins?: unknown;
  } | null;
  const plugins = data?.plugins;
  if (!plugins || typeof plugins !== 'object') return [];
  const out: InstalledPlugin[] = [];
  for (const [id, list] of Object.entries(plugins)) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const rec = toRecord(id, raw);
      if (rec) out.push(rec);
    }
  }
  return out;
}

// Windows paths ignore case; other platforms do not.
function samePath(a: string, b: string, platform: NodeJS.Platform): boolean {
  const norm = (p: string): string => (platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
  return norm(a) === norm(b);
}

/** Records that apply: project and local scopes only when projectPath is this project. */
export function installedPluginsFor(
  pluginsRoot: string,
  projectRoot?: string,
  platform: NodeJS.Platform = process.platform,
): InstalledPlugin[] {
  return readInstalledPlugins(pluginsRoot).filter((r) => {
    if (r.scope !== 'project' && r.scope !== 'local') return true;
    return Boolean(projectRoot && r.projectPath && samePath(r.projectPath, projectRoot, platform));
  });
}

function versionParts(dir: string): number[] | null {
  const m = /^v?(\d+(?:\.\d+)*)/.exec(path.basename(dir));
  return m ? m[1].split('.').map(Number) : null;
}

function compareVersions(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function isPrerelease(dir: string): boolean {
  return /^v?\d+(?:\.\d+)*-/.test(path.basename(dir));
}

// Parsed versions rank above unparsed; mtime only breaks ties or ranks unparsed folders.
export function newestVersion(dirs: string[]): string | undefined {
  const dated = dirs.map((d) => ({ d, v: versionParts(d), t: fs.statSync(d).mtimeMs }));
  const byNewest = (x: (typeof dated)[number], y: (typeof dated)[number]): number => {
    if (x.v && !y.v) return -1;
    if (!x.v && y.v) return 1;
    if (!x.v || !y.v) return y.t - x.t;
    const pre = Number(isPrerelease(x.d)) - Number(isPrerelease(y.d));
    return compareVersions(y.v, x.v) || pre || y.t - x.t;
  };
  return dated.sort(byNewest)[0]?.d;
}

export function subDirs(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => path.join(dir, e.name));
}

const isLive = (dir: string): boolean => !fs.existsSync(path.join(dir, '.orphaned_at'));

/** Fallback layout <root>/cache/<marketplace>/<plugin>/<version>/: newest live version each. */
export function cachedPluginDirs(pluginsRoot: string): CachedPluginDir[] {
  const out: CachedPluginDir[] = [];
  for (const market of subDirs(path.join(pluginsRoot, 'cache'))) {
    for (const plugin of subDirs(market)) {
      const dir = newestVersion(subDirs(plugin).filter(isLive));
      if (dir) out.push({ marketplace: path.basename(market), plugin: path.basename(plugin), dir });
    }
  }
  return out;
}
