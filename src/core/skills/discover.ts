import fs from 'node:fs';
import path from 'node:path';

export type SkillSource = 'project' | 'user' | 'plugin';

export interface SkillInfo {
  name: string;
  description: string;
  source: SkillSource;
  path: string;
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

/** Parses `name` and `description` from a leading `---` block; null when absent. */
export function parseFrontmatter(text: string): { name: string; description: string } | null {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  if (lines[0]?.trim() !== '---') return null;
  const found: Record<string, string> = {};
  for (const line of lines.slice(1)) {
    if (line.trim() === '---') break;
    const m = /^(name|description):\s*(.*)$/.exec(line);
    if (m) found[m[1]] = unquote(m[2]);
  }
  if (!found.name) return null;
  const description = (found.description ?? '').slice(0, MAX_DESCRIPTION);
  return { name: found.name, description };
}

function readSkill(file: string, source: SkillSource): SkillInfo | null {
  const mtimeMs = fs.statSync(file).mtimeMs;
  const hit = cache.get(file);
  if (hit && hit.mtimeMs === mtimeMs) return hit.info;
  const meta = parseFrontmatter(readHead(file));
  const info = meta ? { ...meta, source, path: file } : null;
  cache.set(file, { mtimeMs, info });
  return info;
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

/** Skills from project, user and plugin folders; frontmatter only. */
export function discoverSkills(roots: SkillRoots): SkillInfo[] {
  const found: SkillInfo[] = [];
  if (roots.projectRoot) {
    found.push(...scanDir(path.join(roots.projectRoot, '.claude', 'skills'), 'project'));
  }
  if (roots.homeDir) {
    found.push(...scanDir(path.join(roots.homeDir, '.claude', 'skills'), 'user'));
  }
  for (const dir of roots.pluginSkillDirs ?? []) found.push(...scanDir(dir, 'plugin'));
  return found;
}
