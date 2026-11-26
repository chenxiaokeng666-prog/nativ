// nativ escalation resolve: digest entry, undo, release, and the refusals.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveEscalation } from '../dist/core/architect-edits.js';
import { listDigest } from '../dist/core/review-digest.js';
import { undoDigestEntry } from '../dist/core/review/undo.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-esc-'));
fs.mkdirSync(path.join(root, '.ai'));
const planFile = path.join(root, '.ai', 'master_plan.json');
const escFile = path.join(root, '.ai', 'escalation.json');
const task = (id, extra = {}) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: ['a.ts'],
  status: 'blocked', verificationCommand: 'true', ...extra,
});
const esc = (id, taskId) => ({ id, taskId, type: 'schema_flaw', summary: 's', status: 'pending_review' });
fs.writeFileSync(planFile, JSON.stringify({
  version: '1.0.0', projectName: 'd', lastUpdated: 'x', overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [task('t1'), task('t2', { claimedBy: 'me' })] }],
}));
fs.writeFileSync(escFile, JSON.stringify({ version: '1', projectName: 'd',
  escalations: [esc('esc-1', 't1'), esc('esc-2', 't2'), esc('esc-3', 't1')] }));
const status = (id) => JSON.parse(fs.readFileSync(planFile, 'utf8')).milestones[0].tasks.find((t) => t.id === id).status;
const escStatus = (id) => JSON.parse(fs.readFileSync(escFile, 'utf8')).escalations.find((e) => e.id === id).status;
const saved = { ...process.env };
try {
  delete process.env.NATIV_RUN_ID;
  process.env.NATIV_AGENT_ID = 'me';
  assert.match(resolveEscalation(root, { escalationId: 'esc-1' }).message, /--notes/);
  assert.match(resolveEscalation(root, { escalationId: 'esc-2', notes: 'n', release: true }).message, /claimed by you/);
  assert.equal(escStatus('esc-2'), 'pending_review');
  process.env.NATIV_RUN_ID = 'run-1';
  assert.match(resolveEscalation(root, { escalationId: 'esc-1', notes: 'n' }).message, /queue runner/);
  delete process.env.NATIV_RUN_ID;

  const done = resolveEscalation(root, { escalationId: 'esc-1', notes: 'fixed', release: true });
  assert.equal(done.ok, true);
  assert.equal(escStatus('esc-1'), 'resolved');
  assert.equal(status('t1'), 'pending');
  const entry = listDigest(root, {}).value.entries.find((e) => e.kind === 'escalation');
  assert.equal(entry.decider.claimed, true);
  assert.equal(entry.decision, 'applied');
  assert.equal(undoDigestEntry(root, entry.id, 'Ann').ok, true);
  assert.equal(escStatus('esc-1'), 'pending_review');
  assert.equal(status('t1'), 'blocked');
} finally {
  process.env = saved;
}
console.log('escalation resolve ok');
