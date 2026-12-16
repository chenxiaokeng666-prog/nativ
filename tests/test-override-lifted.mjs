// Overrides say what they lifted and whether the gate passed after them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { buildEvidence, renderEvidenceMarkdown } from '../dist/modules/app/index.js';
import { runTaskShow } from '../dist/commands/task/task-show.js';
import { appendEvent } from '../dist/modules/insights/index.js';
import { describeOverrides } from '../dist/modules/app/index.js';
import { recordOverride } from '../dist/app/task-shared.js';

console.log('--- Override lifted ---');

const at = (n) => `2026-12-01T00:00:0${n}.000Z`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-override-lifted-'));
const task = {
  id: 't1', title: 'T', description: '', assignedSubagent: 'backend', dependencies: [],
  targetFiles: [], status: 'completed', verificationCommand: 'node -e 0',
  overrides: [
    { action: 'start --force', at: at(1), by: 'owner' },
    { action: 'complete --no-verify', at: at(5) },
  ],
};
const plan = {
  version: '1.0.0', projectName: 'ov', lastUpdated: at(0), overallStatus: 'in_progress',
  activeMilestoneId: 'm1', milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [task] }],
};
fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
fs.writeFileSync(path.join(dir, '.ai/master_plan.json'), JSON.stringify(plan));
execSync('git init -q -b main && git config user.email t@t && git config user.name t', { cwd: dir });
execSync('git add -A && git commit -qm init', { cwd: dir });
appendEvent(dir, {
  v: 1, at: at(2), src: 'cli', lane: { id: 'cli:test' }, task: { id: 't1', via: 'command' },
  kind: 'verify', data: { pass: true, durationMs: 10 },
});

// Old entries show the default for their action; gate status comes from later verify events.
const views = describeOverrides(task.overrides, [{ at: at(2), pass: true }]);
assert.equal(views[0].lifted, 'the three-attempt block only');
assert.equal(views[0].gateAfter, 'passed');
assert.equal(views[1].lifted, 'the check');
assert.equal(views[1].gateAfter, 'not run');
assert.equal(describeOverrides(task.overrides, [{ at: at(3), pass: false }])[0].gateAfter, 'failed');

// New entries carry the field.
const fresh = { ...task, overrides: undefined };
recordOverride(fresh, 'reclaim --force', dir);
assert.equal(fresh.overrides[0].lifted, 'the claim hold');

const result = await buildEvidence({ dir, ids: ['t1'] });
assert.ok(result.ok);
const [t] = result.pack.tasks;
assert.equal(t.overrides[0].gateAfter, 'passed');
assert.equal(t.overrides[1].gateAfter, 'not run');
const md = renderEvidenceMarkdown(result.pack);
assert.match(md, /Lifted: the three-attempt block only\. Gate after: passed/);
assert.match(md, /Lifted: the check\. Gate after: not run/);

const lines = [];
const original = console.log;
console.log = (...a) => lines.push(a.join(' '));
try {
  await runTaskShow('t1', dir, { json: true });
} finally {
  console.log = original;
}
const shown = JSON.parse(lines.join('\n'));
assert.equal(shown.overrides[0].lifted, 'the three-attempt block only');
assert.equal(shown.overrides[0].gateAfter, 'passed');
assert.equal(shown.overrides[1].gateAfter, 'not run');

fs.rmSync(dir, { recursive: true, force: true });
console.log('✔ overrides show what they lifted and the gate after');
