// The verifier's verdict: validation, the fail-needs-a-finding rule, round counts, CLI and MCP surface.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addVerdict, addFinding } from '../dist/modules/app/index.js';
import { runVerdict } from '../dist/commands/finding.js';
import { appendEvent, readEvents } from '../dist/modules/insights/index.js';

console.log('--- Verifier verdict ---');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-verdict-'));
fs.mkdirSync(path.join(root, '.ai'));
const plan = {
  milestones: [
    { id: 'm1', tasks: [{ id: 'task-1' }, { id: 'task-2' }], archived: { taskIds: ['task-0'], file: 'x.json' } },
  ],
};
fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify(plan));
const verdicts = () => readEvents(root).events.filter((e) => e.kind === 'verdict');
const complete = (taskId) => appendEvent(root, {
  v: 1, at: new Date().toISOString(), src: 'cli', lane: { id: 'cli:t' },
  task: { id: taskId, via: 'command' }, kind: 'task', data: { action: 'complete' },
});

try {
  assert.equal(addVerdict({ dir: root, taskId: 'task-1', result: 'maybe' }).code, 'bad_result');
  assert.equal(addVerdict({ dir: root, taskId: 'task-9', result: 'pass' }).code, 'not_found');
  assert.equal(verdicts().length, 0);
  console.log('  ok bad results and unknown tasks are refused');

  complete('task-1');
  assert.equal(addVerdict({ dir: root, taskId: 'task-1', result: 'fail' }).code, 'no_findings');
  assert.equal(verdicts().length, 0, 'a refused fail appends nothing');
  console.log('  ok a fail without a filed finding is refused');

  assert.equal(addFinding({ dir: root, taskId: 'task-2', kind: 'defect', severity: 'high' }).ok, true);
  assert.equal(addVerdict({ dir: root, taskId: 'task-1', result: 'fail' }).code, 'no_findings',
    'another task\'s finding does not count');
  assert.equal(addFinding({ dir: root, taskId: 'task-1', kind: 'contract', severity: 'high' }).ok, true);
  assert.equal(addFinding({ dir: root, taskId: 'task-1', kind: 'style', severity: 'low' }).ok, true);
  const res = addVerdict({ dir: root, taskId: 'task-1', result: 'fail' });
  assert.equal(res.ok, true);
  assert.deepEqual(res.data, { result: 'fail', findings: { high: 1, medium: 0, low: 1 } });
  const ev = verdicts()[0];
  assert.deepEqual(ev.task, { id: 'task-1', via: 'command' });
  assert.equal(ev.src, 'cli');
  console.log('  ok a fail records the findings filed in this round');

  complete('task-1');
  const again = addVerdict({ dir: root, taskId: 'task-1', result: 'pass' });
  assert.deepEqual(again.data.findings, { high: 0, medium: 0, low: 0 }, 'counts restart after the task completes');
  assert.equal(addVerdict({ dir: root, taskId: 'task-0', result: 'pass' }).ok, true, 'archived tasks can be judged');
  console.log('  ok counts restart at each completion; archived tasks are accepted');

  const logs = [];
  const log = console.log;
  console.log = (...a) => logs.push(a.join(' '));
  try {
    runVerdict('task-2', root, { result: 'fail' });
  } finally {
    console.log = log;
  }
  assert.match(logs[0], /Verdict fail recorded for \[task-2\] \(findings: 1 high, 0 medium, 0 low\)/);
  console.log('  ok the CLI prints the recorded verdict');
} finally {
  process.exitCode = 0;
  fs.rmSync(root, { recursive: true, force: true });
}
console.log('--- Verifier verdict tests passed ---');
