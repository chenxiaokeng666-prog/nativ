// Skills reported for a task: named skills, skill map hits, limit of 5, on temp folders.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { skillsForTask, MAX_TASK_SKILLS } from '../dist/core/skills/match.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'task-skills-'));
const project = path.join(tmp, 'project');
const home = path.join(tmp, 'home');

function addSkill(root, name) {
  const dir = path.join(root, '.claude', 'skills', name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: About ${name}\n---\nbody`);
}

try {
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  const roots = { projectRoot: project, homeDir: home };
  const task = { skills: ['alpha'], targetFiles: ['src/ui/a.tsx'], assignedSubagent: 'frontend' };

  assert.deepEqual(skillsForTask(task, roots), []);

  addSkill(project, 'alpha');
  addSkill(home, 'beta');
  const named = skillsForTask(task, roots);
  assert.equal(named.length, 1);
  assert.equal(named[0].name, 'alpha');
  assert.equal(named[0].why, 'task');
  assert.equal(named[0].source, 'project');

  const stateDir = path.join(project, '.ai');
  fs.mkdirSync(stateDir, { recursive: true });
  const { resolveState, statePath } = await import('../dist/modules/state/index.js');
  const mapFile = statePath(resolveState(project), 'skillMap');
  fs.mkdirSync(path.dirname(mapFile), { recursive: true });
  fs.writeFileSync(mapFile, JSON.stringify([
    { skill: 'beta', files: ['src/ui/**'] },
    { skill: 'alpha', files: ['src/ui/**'] },
    { skill: 'gamma', files: ['docs/**'] },
  ]));
  const mapped = skillsForTask(task, roots);
  assert.deepEqual(mapped.map((s) => [s.name, s.why]), [['alpha', 'task'], ['beta', 'map:src/ui/**']]);
  assert.equal(mapped[1].source, 'user');

  const fm = path.join(project, '.claude', 'skills', 'fm');
  fs.mkdirSync(fm, { recursive: true });
  fs.writeFileSync(path.join(fm, 'SKILL.md'), '---\nname: fm\ndescription: d\npaths: src/**\n---\nb');
  const withFm = skillsForTask(task, roots);
  assert.deepEqual(withFm.map((s) => [s.name, s.why]),
    [['alpha', 'task'], ['beta', 'map:src/ui/**'], ['fm', 'frontmatter']]);
  const noNames = skillsForTask({ targetFiles: ['src/x.ts'] }, roots);
  assert.deepEqual(noNames.map((s) => s.why), ['frontmatter']);

  const many = Array.from({ length: 8 }, (_, i) => `s${i}`);
  many.forEach((n) => addSkill(project, n));
  const capped = skillsForTask({ skills: many, targetFiles: [] }, roots);
  assert.equal(capped.length, MAX_TASK_SKILLS);
  console.log('test-task-next-skills passed');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
