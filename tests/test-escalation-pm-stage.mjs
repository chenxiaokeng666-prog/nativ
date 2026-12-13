// New escalations record stage pm; triage takes the architect stage only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { escalateTask } from '../dist/app/index.js';
import { runTriage } from '../dist/runner/triage-run.js';
import { triageBlocker } from '../dist/runner/triage-store.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-esc-stage-'));
fs.mkdirSync(path.join(root, '.ai'));
const escFile = path.join(root, '.ai', 'escalation.json');
const task = (id) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: ['a.ts'],
  status: 'in_progress', verificationCommand: 'true',
});
fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify({
  version: '1.0.0', projectName: 'd', lastUpdated: 'x', overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [task('t1')] }],
}));
const read = () => JSON.parse(fs.readFileSync(escFile, 'utf8')).escalations;

// new escalation is stage pm
const res = await escalateTask({ taskId: 't1', root, type: 'schema_flaw' }, { contractsBase: root });
assert.equal(res.ok, true);
assert.equal(read()[0].stage, 'pm');

// legacy record is architect: triage takes it, and skips the pm one
const legacy = { id: 'esc-99', taskId: 't1', type: 'schema_flaw', summary: 's', status: 'pending_review' };
const data = JSON.parse(fs.readFileSync(escFile, 'utf8'));
data.escalations.push(legacy);
fs.writeFileSync(escFile, JSON.stringify(data));
assert.equal(read().find((e) => e.id === 'esc-99').stage, undefined);

// triage takes architect stage only
const sink = { write: () => true };
const results = await runTriage(undefined, root, { all: true, json: true, output: sink });
const ids = results.map((r) => r.escalationId);
assert.deepEqual(ids, ['esc-99']);

// direct triage of a pm escalation refuses, pointing to the PM settle step
const pmId = read()[0].id;
const refusal = triageBlocker(root, pmId);
assert.match(refusal, /stage pm/);
assert.match(refusal, /settle/);
assert.equal(triageBlocker(root, 'esc-99'), null);
process.exitCode = 0;

fs.rmSync(root, { recursive: true, force: true });
console.log('escalation-pm-stage: ok');
