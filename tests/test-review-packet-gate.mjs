// Plan change packets show the task's check and its latest escalation inside the data fence.
import assert from 'node:assert/strict';
import { buildPacket, MAX_PACKET_BYTES } from '../dist/core/review/packet.js';

console.log('--- Review packet gate ---');

const task = {
  id: 'task-1', title: 'T', description: 'd', assignedSubagent: 'backend', dependencies: [],
  targetFiles: ['src/a.ts'], status: 'pending', notes: 'careful note',
  verificationCommand: 'node tests/test-hidden.mjs',
};
const plan = {
  version: '1.0.0', projectName: 'demo', lastUpdated: 'x', overallStatus: 'in_progress',
  activeMilestoneId: 'm1', milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [task] }],
};
const escalations = [{
  id: 'e-1', taskId: 'task-1', type: 'schema_flaw', reportedBy: 'backend', timestamp: '2026-01-01',
  summary: 'gap found', details: 'column missing', affectedContracts: ['.ai/db_schema.json'], status: 'resolved',
}];
const record = {
  kind: 'plan_change',
  record: {
    id: 'pc-1', status: 'proposed', taskId: 'task-1', reason: 'why', createdAt: 'x',
    change: { addTargetFiles: ['tests/test-hidden.mjs'] },
  },
};

const { text } = buildPacket(process.cwd(), { plan, escalations }, record);
const fenced = text.split('```')[1];
assert.ok(fenced.includes('node tests/test-hidden.mjs'), 'check command in fence');
assert.ok(fenced.includes('careful note'), 'notes in fence');
assert.ok(fenced.includes('gap found') && fenced.includes('column missing'), 'escalation in fence');
assert.ok(fenced.includes('.ai/db_schema.json'), 'affected files in fence');
assert.ok(Buffer.byteLength(text) <= MAX_PACKET_BYTES);
console.log('ok');
