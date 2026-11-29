import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runTaskComplete } from '../dist/commands/task.js';
import { humanOnlyRelease } from '../dist/core/attempts.js';
import { loadLedger } from '../dist/governor/store.js';
import { resolveVerifyTimeout, runsFullSuite } from '../dist/core/verify-timeout.js';

console.log('--- Gate timeout ---');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-vt-'));
fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
fs.mkdirSync(path.join(dir, '.nativ'), { recursive: true });
const resolve = (task, flag) => resolveVerifyTimeout(dir, task, flag);

assert.deepEqual(resolve({ verificationCommand: 'node x.mjs' }), { ms: 120000, source: 'default' });
assert.equal(resolve({ verificationCommand: 'npm run build && npm test' }).ms, 900000);
assert.equal(runsFullSuite('node tests/run-all.mjs'), true);
assert.equal(runsFullSuite('node tests/test-a.mjs'), false);
fs.writeFileSync(path.join(dir, '.nativ', 'config.json'), '{"verify":{"timeoutMs":5000}}');
assert.deepEqual(resolve({ verificationCommand: 'npm test' }), { ms: 5000, source: 'config' });
assert.deepEqual(resolve({ verifyTimeoutMs: 7000, verificationCommand: 'npm test' }), { ms: 7000, source: 'task' });
assert.equal(resolve({ verifyTimeoutMs: 500 }).source, 'config');
assert.deepEqual(resolve({ verifyTimeoutMs: 7000 }, 9000), { ms: 9000, source: 'flag' });
console.log('  ✔ resolver order and full-suite detection');
fs.rmSync(path.join(dir, '.nativ', 'config.json'));

const sleep = 'node -e "setTimeout(()=>{},20000)"';
const quick = 'node -e "process.exit(0)"';
const mk = (cmd) => ({
  id: 't', title: 't', description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: [],
  status: 'in_progress', verificationCommand: cmd, verifyTimeoutMs: 1000,
});
const planFile = path.join(dir, '.ai', 'master_plan.json');
const write = (cmd) => fs.writeFileSync(planFile, JSON.stringify({
  version: '1.0.0', projectName: 'vt', lastUpdated: new Date().toISOString(),
  overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [mk(cmd)] }],
}));
const status = () => JSON.parse(fs.readFileSync(planFile, 'utf8')).milestones[0].tasks[0].status;
const logs = [console.log, console.error];
const savedAgent = process.env.NATIV_AGENT_ID;
process.env.NATIV_AGENT_ID = 'a1';
const run = async () => {
  await runTaskComplete('t', dir);
  process.exitCode = undefined;
};
try {
  console.log = () => {};
  console.error = () => {};
  write(sleep);
  await run();
  let entry = loadLedger(dir).t;
  assert.equal(entry.verifyTimeouts, 1);
  assert.equal(entry.verifyFailures ?? 0, 0);
  assert.equal(status(), 'in_progress');
  assert.equal(humanOnlyRelease(dir, 't'), false);
  write(quick);
  await run();
  assert.equal(loadLedger(dir).t.verifyTimeouts, 0);
  write(sleep);
  await run();
  await run();
  entry = loadLedger(dir).t;
  assert.equal(entry.verifyTimeouts, 2);
  assert.equal(entry.verifyFailures ?? 0, 0);
  assert.equal(status(), 'blocked');
  assert.equal(humanOnlyRelease(dir, 't'), true);
} finally {
  [console.log, console.error] = logs;
  process.env.NATIV_AGENT_ID = savedAgent;
  if (savedAgent === undefined) delete process.env.NATIV_AGENT_ID;
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log('  ✔ a timeout is not a failure, a pass resets, two in a row block');
