import { overlaps } from '../../modules/learning/index.js';
import { discoverSkills, type SkillInfo, type SkillRoots } from './discover.js';
import { matchSkillMap, readSkillMap } from './skill-map.js';

export const MAX_TASK_SKILLS = 5;

export interface TaskSkill extends SkillInfo {
  why: string;
}

export interface SkillTask {
  skills?: string[];
  targetFiles: string[];
  assignedSubagent?: string;
}

/** Skills for one task: named ones first, then skill map hits, then frontmatter paths; at most 5, no bodies. */
export function skillsForTask(task: SkillTask, roots: SkillRoots): TaskSkill[] {
  if (!roots.projectRoot) throw new Error('skillsForTask needs roots.projectRoot');
  const wanted = new Map<string, string>();
  for (const name of task.skills ?? []) wanted.set(name, 'task');
  const map = readSkillMap(roots.projectRoot);
  for (const hit of matchSkillMap(map, task.targetFiles, task.assignedSubagent)) {
    if (!wanted.has(hit.skill)) wanted.set(hit.skill, `map:${hit.glob}`);
  }
  const found = discoverSkills(roots);
  if (found.length === 0) return [];
  const result: TaskSkill[] = [];
  for (const [name, why] of wanted) {
    const info = found.find((s) => s.name === name);
    if (info) result.push({ ...info, why });
  }
  for (const info of found) {
    if (result.some((r) => r.name === info.name)) continue;
    const hit = info.paths?.some((p) => task.targetFiles.some((f) => overlaps(f, p)));
    if (hit) result.push({ ...info, why: 'frontmatter' });
  }
  return result.slice(0, MAX_TASK_SKILLS);
}
