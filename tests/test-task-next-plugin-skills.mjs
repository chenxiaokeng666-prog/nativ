// task next reports a skill that lives in an installed plugin folder.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-skills-'));
const saved = {};
for (const k of ['HOME', 'USERPROFILE', 'CLAUDE_CODE_PLUGIN_CACHE_DIR']) saved[k] = process.env[k];
const logs = [];
const realLog = console.log;
try {
  const project = path.join(tmp, 'project');
  const home = path.join(tmp, 'home');
  const cache = path.join(tmp, 'cache');
  fs.mkdirSync(path.join(project, '.ai'), { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  const skillDir = path.join(cache, 'cache', 'market', 'plug', '1.0.0', 'skills', 'gamma');
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '---\nname: gamma\ndescription: About gamma\n---\nbody');
  const task = {
    id: 't1', title: 't1', description: '', assignedSubagent: 'backend', dependencies: [],
    targetFiles: [], status: 'pending', verificationCommand: 'true', skills: ['gamma'],
  };
  const plan = {
    version: '1.0.0', projectName: 'p', lastUpdated: new Date().toISOString(),
    overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [task] }],
  };
  fs.writeFileSync(path.join(project, '.ai', 'master_plan.json'), JSON.stringify(plan));

  process.env.HOME = home;
  process.env.USERPROFILE = home;
  process.env.CLAUDE_CODE_PLUGIN_CACHE_DIR = cache;
  const { runTaskNext } = await import('../dist/commands/task/task-query.js');
  console.log = (...a) => logs.push(a.join(' '));
  await runTaskNext(project, { json: true });
  console.log = realLog;

  const out = JSON.parse(logs.join('\n'));
  assert.equal(out.status, 'ready');
  assert.equal(out.task.skills.length, 1);
  assert.equal(out.task.skills[0].name, 'gamma');
  assert.equal(out.task.skills[0].source, 'plugin');
  console.log('ok');
} finally {
  console.log = realLog;
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}
