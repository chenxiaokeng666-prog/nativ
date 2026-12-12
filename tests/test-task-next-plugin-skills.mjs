// skillsForTask finds a skill that lives in an installed plugin folder.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { skillsForTask } from '../dist/core/skills/match.js';
import { pluginSkillDirs } from '../dist/core/skills/plugin-dirs.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-skills-'));
try {
  const project = path.join(tmp, 'project');
  const pluginDir = path.join(tmp, 'plugin-skills');
  fs.mkdirSync(project, { recursive: true });
  const skillDir = path.join(pluginDir, 'gamma');
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '---\nname: gamma\ndescription: About gamma\n---\nbody');
  const task = { skills: ['gamma'], targetFiles: [], assignedSubagent: 'backend' };
  const found = skillsForTask(task, { projectRoot: project, pluginSkillDirs: [pluginDir] });
  assert.equal(found.length, 1);
  assert.equal(found[0].name, 'gamma');
  assert.ok(pluginSkillDirs(tmp).length >= 1);
  console.log('ok');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
