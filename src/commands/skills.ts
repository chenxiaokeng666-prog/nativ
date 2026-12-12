// nativ skills list | map | unmap: the skills found for this project and the file map.
import path from 'node:path';
import os from 'node:os';
import {
  discoverSkills,
  installedPluginSkillDirs,
  mapSkill,
  readSkillMap,
  unmapSkill,
} from '../modules/plan/index.js';
import { resolveAssetDir } from '../modules/state/index.js';

export interface SkillsOptions {
  json?: boolean;
  files?: string;
  role?: string;
}

function rootOf(dir?: string): string {
  return path.resolve(dir || process.cwd());
}

// The plugin this install ships, then the installed plugins' skills folders.
function pluginSkillDirs(): string[] {
  const bundled = path.join(resolveAssetDir(import.meta.url, 'plugin'), 'skills');
  const installed = installedPluginSkillDirs(os.homedir(), process.env.CLAUDE_PLUGIN_CACHE_DIR);
  return [bundled, ...installed];
}

export function runSkillsList(dir?: string, options: SkillsOptions = {}) {
  const root = rootOf(dir);
  const skills = discoverSkills({
    projectRoot: root,
    homeDir: os.homedir(),
    pluginSkillDirs: pluginSkillDirs(),
  });
  const map = readSkillMap(root);
  if (options.json) {
    console.log(JSON.stringify({ skills, map }, null, 2));
    return { skills, map };
  }
  for (const s of skills) console.log(`${s.name} [${s.source}] ${s.description}`);
  for (const m of map) {
    console.log(`map: ${m.skill} <- ${m.files.join(', ')}${m.role ? ` (role ${m.role})` : ''}`);
  }
  return { skills, map };
}

export function runSkillsMap(skill: string, dir?: string, options: SkillsOptions = {}) {
  const files = (options.files ?? '').split(',').map((f) => f.trim()).filter(Boolean);
  const rule = { skill, files, ...(options.role ? { role: options.role } : {}) };
  const map = mapSkill(rootOf(dir), rule);
  console.log(`Mapped ${skill} to ${files.join(', ')}`);
  return map;
}

export function runSkillsUnmap(skill: string, dir?: string) {
  const removed = unmapSkill(rootOf(dir), skill);
  console.log(removed ? `Removed ${removed} rule(s) for ${skill}` : `No rule for ${skill}`);
  return removed;
}
