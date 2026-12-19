// nativ escalation settle: PM-only, grant needed, stage pm only, digest entry with undo.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runEscalationSettle } from '../dist/commands/escalation.js';
import { mintGrant } from '../dist/core/grants.js';
import { recordGateResult } from '../dist/core/attempts.js';
import { createProgram } from '../dist/index.js';
import { listDigest } from '../dist/core/review-digest.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-settle-'));
fs.mkdirSync(path.join(root, '.ai'));
const task = (id) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: ['a.ts'],
  status: 'blocked', verificationCommand: 'true',
});
const planFile = path.join(root, '.ai', 'master_plan.json');
fs.writeFileSync(planFile, JSON.stringify({
  version: '1.0.0', projectName: 'd', lastUpdated: 'x', overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: ['t1', 't6', 't7'].map(task) }],
}));
const taskStatus = (id) => JSON.parse(fs.readFileSync(planFile, 'utf8')).milestones[0].tasks
  .find((t) => t.id === id).status;
const escFile = path.join(root, '.ai', 'escalation.json');
const esc = (id, extra = {}) => ({
  id, taskId: 't1', type: 'schema_flaw', summary: 's', status: 'pending_review', stage: 'pm', ...extra,
});
fs.writeFileSync(escFile, JSON.stringify({ version: '1', projectName: 'd', escalations: [
  esc('esc-1'), esc('esc-2'), esc('esc-3', { type: 'missing_credential' }),
  esc('esc-4', { stage: 'architect' }), esc('esc-5'),
  esc('esc-6', { taskId: 't6' }), esc('esc-7', { taskId: 't7' }),
] }));
const read = (id) => JSON.parse(fs.readFileSync(escFile, 'utf8')).escalations.find((e) => e.id === id);
const key = () => 'k';
const grantDir = path.join(root, '.nativ', 'grants');
const mint = (a) => mintGrant({
  dir: grantDir, verb: 'escalation settle', args: a, keyProvider: key, caller: 'pm', sessionId: 's',
});
const run = (id, opts = {}) => {
  const args = `${id} --notes ${opts.notes ?? 'covered'}`;
  return runEscalationSettle(id, root, { notes: 'covered', ...opts, keyProvider: key, args });
};
const grantFor = (id, notes = 'covered') => mint(`${id} --notes ${notes}`);
const saved = process.exitCode;

// no grant refuses
await run('esc-1');
assert.equal(read('esc-1').status, 'pending_review', 'no grant refuses');

// pm settles with grant
grantFor('esc-1');
await run('esc-1');
assert.equal(read('esc-1').status, 'resolved', 'pm settles with grant');
const entries = listDigest(root, {}).value.entries;
assert.equal(entries.length, 1);
assert.equal(entries[0].ref, 'esc-1');
assert.equal(entries[0].undo.status, 'available');

// pass to architect
grantFor('esc-2');
await run('esc-2', { to: 'architect' });
assert.equal(read('esc-2').stage, 'architect', 'pass to architect');
assert.equal(read('esc-2').status, 'pending_review');

// credential not settleable
grantFor('esc-3');
await run('esc-3');
assert.equal(read('esc-3').status, 'pending_review', 'credential not settleable');

// architect stage refused
grantFor('esc-4');
await run('esc-4');
assert.equal(read('esc-4').status, 'pending_review', 'architect stage refused');

// notes required
mint('esc-5 --notes ');
await run('esc-5', { notes: ' ' });
assert.equal(read('esc-5').status, 'pending_review');

// settle without release leaves the task blocked (esc-1 above)
assert.equal(taskStatus('t1'), 'blocked', 'no release keeps it blocked');

// settle with release returns the task to pending
grantFor('esc-6');
await run('esc-6', { release: true });
assert.equal(read('esc-6').status, 'resolved');
assert.equal(taskStatus('t6'), 'pending', 'release returns it to pending');

// attempts-locked task is not released
for (let i = 0; i < 3; i++) recordGateResult(root, 't7', false);
grantFor('esc-7');
const errors = [];
const origError = console.error;
console.error = (m) => errors.push(String(m));
await run('esc-7', { release: true });
console.error = origError;
assert.equal(read('esc-7').status, 'pending_review', 'locked task leaves escalation open');
assert.equal(taskStatus('t7'), 'blocked');
assert.match(errors.join(' '), /only a person or an active delegation may/);

// the command line declares --release
const escalationCmd = createProgram().commands.find((c) => c.name() === 'escalation');
const settleCmd = escalationCmd.commands.find((c) => c.name() === 'settle');
const releaseOpt = settleCmd.options.find((o) => o.long === '--release');
assert.ok(releaseOpt, 'escalation settle declares --release');
assert.match(releaseOpt.description, /pending/);

process.exitCode = saved;
fs.rmSync(root, { recursive: true, force: true });
console.log('escalation-settle: ok');
