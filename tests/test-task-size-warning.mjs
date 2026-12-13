import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { runTaskAdd, taskSizeWarning } from '../src/commands/task/task-add.ts';

console.log('--- Starting Task Size Warning Tests ---');

assert.equal(taskSizeWarning(['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts']), null);
assert.equal(taskSizeWarning([]), null);

const many = taskSizeWarning(['a', 'b', 'c', 'd', 'e', 'f']);
assert.match(many, /6 target files/);
assert.match(many, /split/i);

for (const glob of ['src/**/*.ts', 'src/*', '*']) {
  const warning = taskSizeWarning([glob]);
  assert.ok(warning.includes(glob), glob);
  assert.match(warning, /split/i);
}
assert.equal(taskSizeWarning(['src/deep/dir/*']), null);

// runTaskAdd prints the warning on stderr and still adds the task.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-size-warning-'));
try {
  fs.mkdirSync(path.join(dir, '.ai'));
  spawnSync('git', ['init', '-q'], { cwd: dir });
  const plan = {
    version: '1.0.0', projectName: 'size', lastUpdated: new Date().toISOString(),
    overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [] }],
  };
  const planFile = path.join(dir, '.ai', 'master_plan.json');
  fs.writeFileSync(planFile, JSON.stringify(plan, null, 2));

  const errors = [];
  const originalError = console.error;
  const originalLog = console.log;
  console.error = (...args) => errors.push(args.join(' '));
  console.log = () => {};
  let result;
  try {
    result = await runTaskAdd('Big task', dir, { files: 'a,b,c,d,e,f', verify: 'npm test' });
  } finally {
    console.error = originalError;
    console.log = originalLog;
  }
  assert.ok(result, 'task is still added');
  assert.ok(errors.some((e) => /6 target files/.test(e)), errors.join('\n'));
  assert.match(fs.readFileSync(planFile, 'utf8'), /Big task/);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('--- Task Size Warning Tests Passed ---');
