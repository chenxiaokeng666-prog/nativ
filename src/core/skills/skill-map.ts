import fs from 'node:fs';
import { writeJsonAtomicSync } from '../lock-manager.js';
import { matchesTarget } from '../path-match.js';
import { parseJsonLoose } from '../json-loose.js';
import { resolveState, statePath } from '../../modules/state/index.js';

export interface SkillMapEntry {
  skill: string;
  files: string[];
  role?: string;
}

function mapFile(projectRoot: string): string {
  return statePath(resolveState(projectRoot), 'skillMap');
}

/** Reads the skill map; a missing file is an empty map, a broken one throws. */
export function readSkillMap(projectRoot: string): SkillMapEntry[] {
  const file = mapFile(projectRoot);
  if (!fs.existsSync(file)) return [];
  const data = parseJsonLoose<unknown>(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(data)) throw new Error(`Skill map ${file} must be a JSON array`);
  return data as SkillMapEntry[];
}

/** Adds a rule, or replaces the rule of the same skill and role. */
export function mapSkill(projectRoot: string, entry: SkillMapEntry): SkillMapEntry[] {
  if (!entry.skill.trim()) throw new Error('Skill name is required');
  if (!entry.files.length) throw new Error('At least one file glob is required (--files)');
  const kept = readSkillMap(projectRoot).filter(
    (e) => !(e.skill === entry.skill && e.role === entry.role),
  );
  const next = [...kept, entry];
  writeJsonAtomicSync(mapFile(projectRoot), next);
  return next;
}

/** Removes every rule of a skill; returns how many were removed. */
export function unmapSkill(projectRoot: string, skill: string): number {
  const all = readSkillMap(projectRoot);
  const kept = all.filter((e) => e.skill !== skill);
  if (kept.length === all.length) return 0;
  writeJsonAtomicSync(mapFile(projectRoot), kept);
  return all.length - kept.length;
}

/** Rules whose globs match one of the task files (and its role, when the rule has one). */
export function matchSkillMap(
  map: SkillMapEntry[],
  files: string[],
  role?: string,
): { skill: string; glob: string }[] {
  const hits: { skill: string; glob: string }[] = [];
  for (const entry of map) {
    if (entry.role && entry.role !== role) continue;
    const glob = entry.files.find((g) => files.some((f) => matchesTarget(f, g)));
    if (glob) hits.push({ skill: entry.skill, glob });
  }
  return hits;
}
