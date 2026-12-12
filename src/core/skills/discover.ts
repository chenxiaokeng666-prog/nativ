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

/** Splits on commas outside braces, so `src/{a,b}/**` stays one glob. */
function splitTopLevel(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of body) {
    if (ch === '{') depth++;
    if (ch === '}') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts;
}

function splitPaths(value: string): string[] {
  const inner = /^\[(.*)\]$/.exec(value.trim());
  const body = inner ? inner[1] : value;
  return splitTopLevel(body).map(unquote).filter(Boolean);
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
  } catch (err) {
    // Only unreadable files are skipped (not cached, so a fix is seen); other errors surface.
    const code = (err as NodeJS.ErrnoException).code ?? '';
    if (['ENOENT', 'EACCES', 'EPERM', 'EISDIR', 'ENOTDIR'].includes(code)) return null;
    throw err;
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
function newestVersion(dirs: string[]): string | undefined {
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
      const newest = newestVersion(subDirs(plugin));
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
