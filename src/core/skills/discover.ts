import fs from 'node:fs';
import path from 'node:path';

export type SkillSource = 'project' | 'user' | 'plugin';

export interface SkillInfo {
  name: string;
  description: string;
  source: SkillSource;
  path: string;
  paths?: string[];
}

export interface SkillRoots {
  projectRoot?: string;
  homeDir?: string;
  /** Folders that hold `<skill>/SKILL.md`, such as an installed plugin's skills folder. */
  pluginSkillDirs?: string[];
}

const HEAD_BYTES = 4096;
const MAX_DESCRIPTION = 200;
const cache = new Map<string, { mtimeMs: number; info: SkillInfo | null }>();

/** Reads only the first bytes of the file, so a skill body is never loaded. */
function readHead(file: string): string {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(HEAD_BYTES);
    const n = fs.readSync(fd, buf, 0, HEAD_BYTES, 0);
    return buf.subarray(0, n).toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

function unquote(value: string): string {
  const v = value.trim();
  const quoted = v.length >= 2 && (v[0] === '"' || v[0] === "'") && v.endsWith(v[0]);
  return quoted ? v.slice(1, -1) : v;
}

function splitPaths(value: string): string[] {
  const inner = /^\[(.*)\]$/.exec(value.trim());
  const body = inner ? inner[1] : value;
  return body.split(',').map(unquote).filter(Boolean);
}

/** Parses `name`, `description` and `paths` from a leading `---` block; null when no name. */
export function parseFrontmatter(
  text: string,
): { name: string; description: string; paths?: string[] } | null {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (lines[0]?.trim() !== '---') return null;
  const found: Record<string, string> = {};
  const paths: string[] = [];
  let inPaths = false;
  for (const line of lines.slice(1)) {
    if (line.trim() === '---') break;
    const item = /^\s*-\s+(.*)$/.exec(line);
    if (inPaths && item) {
      paths.push(...splitPaths(item[1]));
      continue;
    }
    const m = /^(name|description|paths):\s*(.*)$/.exec(line);
    inPaths = m?.[1] === 'paths';
    if (!m) continue;
    if (inPaths) paths.push(...splitPaths(m[2]));
    else found[m[1]] = unquote(m[2]);
  }
  if (!found.name) return null;
  const description = (found.description ?? '').slice(0, MAX_DESCRIPTION);
  return { name: found.name, description, ...(paths.length ? { paths } : {}) };
}

function readSkill(file: string, source: SkillSource): SkillInfo | null {
  try {
    const mtimeMs = fs.statSync(file).mtimeMs;
    const hit = cache.get(file);
    if (hit && hit.mtimeMs === mtimeMs) return hit.info;
    const meta = parseFrontmatter(readHead(file));
    const info = meta ? { ...meta, source, path: file } : null;
    cache.set(file, { mtimeMs, info });
    return info;
  } catch {
    // An unreadable file is skipped alone; it is not cached so a fix is seen.
    return null;
  }
}

function scanDir(dir: string, source: SkillSource): SkillInfo[] {
  if (!fs.existsSync(dir)) return [];
  const found: SkillInfo[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name, 'SKILL.md');
    if (!entry.isDirectory() || !fs.existsSync(file)) continue;
    const info = readSkill(file, source);
    if (info) found.push(info);
  }
  return found;
}

function newestByMtime(dirs: string[]): string | undefined {
  const dated = dirs.map((d) => ({ d, t: fs.statSync(d).mtimeMs }));
  return dated.sort((x, y) => y.t - x.t)[0]?.d;
}

function subDirs(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => path.join(dir, e.name));
}

/** Skills folders of installed plugins: the newest version of each plugin only. */
export function installedPluginSkillDirs(homeDir: string, cacheDirOverride?: string): string[] {
  const cache = cacheDirOverride || path.join(homeDir, '.claude', 'plugins', 'cache');
  const result: string[] = [];
  for (const market of subDirs(cache)) {
    for (const plugin of subDirs(market)) {
      const newest = newestByMtime(subDirs(plugin));
      const skills = newest && path.join(newest, 'skills');
      if (skills && fs.existsSync(skills)) result.push(skills);
    }
  }
  return result;
}

/** Skills from project, user and plugin folders; frontmatter only. */
export function discoverSkills(roots: SkillRoots): SkillInfo[] {
  const all: SkillInfo[] = [];
  if (roots.projectRoot) {
    all.push(...scanDir(path.join(roots.projectRoot, '.claude', 'skills'), 'project'));
  }
  if (roots.homeDir) {
    all.push(...scanDir(path.join(roots.homeDir, '.claude', 'skills'), 'user'));
  }
  for (const dir of roots.pluginSkillDirs ?? []) all.push(...scanDir(dir, 'plugin'));
  const seen = new Set<string>();
  return all.filter((s) => !seen.has(s.name) && seen.add(s.name));
}
