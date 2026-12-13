// Resolving an escalation with release appends to the task notes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveEscalation } from '../dist/core/architect-edits.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-keep-'));
fs.mkdirSync(path.join(root, '.ai'));
const planFile = path.join(root, '.ai', 'master_plan.json');
const task = (id, extra = {}) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: ['a.ts'],
  status: 'blocked', verificationCommand: 'true', ...extra,
});
fs.writeFileSync(planFile, JSON.stringify({
  version: '1.0.0', projectName: 'd', lastUpdated: 'x', overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'M', status: 'in_progress',
    tasks: [task('t1', { notes: 'old note' }), task('t2'), task('t3', { notes: 'keep' })] }],
}));
const esc = (id, taskId) => ({ id, taskId, type: 'schema_flaw', summary: 's', status: 'pending_review' });
fs.writeFileSync(path.join(root, '.ai', 'escalation.json'), JSON.stringify({
  version: '1', projectName: 'd', escalations: [esc('esc-1', 't1'), esc('esc-2', 't2'), esc('esc-3', 't3')],
}));
const notes = (id) => JSON.parse(fs.readFileSync(planFile, 'utf8')).milestones[0].tasks
  .find((t) => t.id === id).notes;
const saved = { ...process.env };
try {
  delete process.env.NATIV_RUN_ID;
  delete process.env.NATIV_AGENT_ID;
  assert.equal(resolveEscalation(root, { escalationId: 'esc-1', notes: 'fixed', release: true }).ok, true);
  assert.equal(notes('t1'), 'old note\nResolved esc-1: fixed');
  assert.equal(resolveEscalation(root, { escalationId: 'esc-2', notes: 'done', release: true }).ok, true);
  assert.equal(notes('t2'), 'Resolved esc-2: done');
  assert.equal(resolveEscalation(root, { escalationId: 'esc-3', notes: 'x' }).ok, true);
  assert.equal(notes('t3'), 'keep');
} finally {
  process.env = saved;
}
console.log('resolve keeps notes ok');
