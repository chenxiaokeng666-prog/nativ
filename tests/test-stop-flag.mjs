import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { runHookCheck } from '../dist/commands/hook.js';
import { setStopFlag, clearStopFlag, stopFilePath } from '../dist/core/stop-flag.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stop-'));
fs.mkdirSync(path.join(root, '.ai'));
const plan = { milestones: [{ id: 'm1', tasks: [{ id: 'task-1', status: 'in_progress', targetFiles: ['a.ts'] }] }] };
fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify(plan));

async function hook(tool = 'Write') {
  let out = '';
  const payload = { tool_name: tool, cwd: root, tool_input: { file_path: path.join(root, 'a.ts') } };
  await runHookCheck(root, {
    input: Readable.from([JSON.stringify(payload)]),
    output: (t) => (out += t),
    mode: 'warn',
  });
  return out;
}
const denied = (out) => out.includes('"deny"') && out.includes('The owner asked agents to stop');

assert.ok(!denied(await hook()), 'no flag allows');
setStopFlag(root);
assert.ok(denied(await hook()), 'fresh flag denies');
assert.ok(denied(await hook('PowerShell')), 'fresh flag denies PowerShell');
assert.ok(!denied(await hook('Read')), 'reads are not denied');
process.env.NATIV_RUN_ID = 'r1';
assert.ok(!denied(await hook()), 'runner children ignore it');
delete process.env.NATIV_RUN_ID;
clearStopFlag(root);
assert.ok(!denied(await hook()), 'cleared flag allows');
setStopFlag(root, undefined, new Date(Date.now() - 3 * 3600 * 1000));
assert.ok(!denied(await hook()), 'expired flag allows');
setStopFlag(root, 'task-2');
assert.ok(!denied(await hook()), 'other task lane is not stopped');
setStopFlag(root, 'task-1');
assert.ok(denied(await hook()), 'matching task lane is stopped');
assert.ok(fs.existsSync(stopFilePath(root)));
console.log('stop flag ok');
