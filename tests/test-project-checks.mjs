import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runTaskComplete } from '../dist/commands/task.js';
import { loadLedger } from '../dist/governor/store.js';
import { parseSettings } from '../dist/core/settings/schema.js';

console.log('--- Project checks at task complete ---');
assert.deepEqual(parseSettings({}).checks.project, []);
assert.deepEqual(parseSettings({ checks: { project: ['a', 'b'] } }).checks.project, ['a', 'b']);
assert.throws(() => parseSettings({ checks: { project: 'a' } }), /checks\.project must be a list/);
assert.throws(() => parseSettings({ checks: { project: [''] } }), /checks\.project must be a list/);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-projchk-'));
fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
fs.mkdirSync(path.join(dir, '.nativ'), { recursive: true });
const marker = path.join(dir, 'ran.txt');
const pass = 'node -e "process.exit(0)"';
const fail = 'node -e "console.error(\'boundary broken\');process.exit(3)"';
const never = `node -e "require('fs').appendFileSync('ran.txt','x')"`;
const setChecks = (project) => fs.writeFileSync(
  path.join(dir, '.nativ', 'config.json'), JSON.stringify({ checks: { project } }),
);
const t = (id, cmd) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: [],
  status: 'in_progress', verificationCommand: cmd,
});
const planFile = path.join(dir, '.ai', 'master_plan.json');
fs.writeFileSync(planFile, JSON.stringify({
  version: '1.0.0', projectName: 'pc', lastUpdated: new Date().toISOString(),
  overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [
    t('ok', pass), t('empty', pass), t('badcheck', fail), t('ownfail', fail), t('skipped', pass),
  ] }],
}));
const taskStatus = (id) => JSON.parse(fs.readFileSync(planFile, 'utf8'))
  .milestones[0].tasks.find((x) => x.id === id).status;
const failures = (id) => loadLedger(dir)[id]?.verifyFailures ?? 0;
const run = async (id, opts) => {
  await runTaskComplete(id, dir, opts);
  process.exitCode = undefined;
};

const logs = [console.log, console.error];
const savedAgent = process.env.NATIV_AGENT_ID;
process.env.NATIV_AGENT_ID = 'a1';
const lines = [];
try {
  console.log = (...a) => lines.push(a.join(' '));
  console.error = (...a) => lines.push(a.join(' '));
  setChecks([]);
  await run('empty');
  assert.equal(taskStatus('empty'), 'completed');
  assert.ok(!lines.join('\n').includes('Project check'));

  setChecks([pass, pass]);
  await run('ok');
  assert.equal(taskStatus('ok'), 'completed');
  assert.ok(lines.join('\n').includes(`Project check passed: ${pass}`));

  lines.length = 0;
  setChecks([fail, never]);
  for (let i = 1; i <= 3; i++) {
    await run('badcheck');
    assert.equal(taskStatus('badcheck'), i < 3 ? 'in_progress' : 'blocked', `attempt ${i}`);
  }
  assert.ok(lines.join('\n').includes('boundary broken'));
  assert.ok(!fs.existsSync(marker), 'later checks are not run after a failure');

  // The task's own check fails: project checks are not run.
  setChecks([never]);
  await run('ownfail');
  assert.ok(!fs.existsSync(marker));
  assert.equal(failures('ownfail'), 1);

  // --no-verify skips them.
  setChecks([never]);
  await run('skipped', { skipVerify: true });
  assert.ok(!fs.existsSync(marker));
} finally {
  [console.log, console.error] = logs;
  if (savedAgent === undefined) delete process.env.NATIV_AGENT_ID;
  else process.env.NATIV_AGENT_ID = savedAgent;
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log('  ✔ project checks run after the task check, in order, and count as failures');
