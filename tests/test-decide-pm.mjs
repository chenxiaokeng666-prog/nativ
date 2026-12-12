// nativ decide: the PM decides with a one-time grant; every decision lands in the digest with undo.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runDecide } from '../dist/commands/decide.js';
import { createMcpServer } from '../dist/mcp/server.js';
import { mintGrant } from '../dist/core/grants.js';
import { proposeLearning, loadLearnings } from '../dist/core/learnings.js';
import { proposePlanChange, loadPlanChanges } from '../dist/core/plan-changes.js';
import { writeAgreement } from '../dist/core/plan-agreement.js';
import { listDigest } from '../dist/core/review-digest.js';
import { resolveState, statePath } from '../dist/modules/state/index.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-decide-'));
fs.mkdirSync(path.join(root, '.ai'));
fs.mkdirSync(path.join(root, '.nativ'));
const task = (id) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: ['src/a.ts'],
  status: 'pending', verificationCommand: 'true', notes: '',
});
const plan = {
  version: '1.0.0', projectName: 'demo', lastUpdated: '2026-01-01T00:00:00.000Z',
  overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [task('t1')] }],
};
fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify(plan));
fs.writeFileSync(path.join(root, 'plan.md'), 'plan');
const home = process.cwd();
process.chdir(root);
writeAgreement(root, {
  planHash: 'h', milestoneIds: ['m1'], taskIds: { m1: ['t1'] },
  goals: [{ id: 'G1', text: 'src work', areas: ['src/**'] }], at: 'now', by: 'human',
});
const good = { goal: 'G1', serves: 't1', source: 'plan:plan.md', risk: 'low', reason: 'ok' };
const dir = statePath(resolveState(root), 'grants');
const grantKey = () => 'test-key';
const grant = (args) => mintGrant({
  dir, verb: 'decide', args, caller: 'pm', sessionId: 's', keyProvider: grantKey,
});
const quiet = async (fn) => {
  const { log, error } = console;
  console.log = console.error = (m) => process.stdout.write(String(m) + "\n");
  try { return await fn(); } finally { Object.assign(console, { log, error }); process.exitCode = 0; }
};
const digest = () => listDigest(root).value.entries;

try {
  const a = proposeLearning(root, { insight: 'one' });
  grant(`lesson ${a.id} approve`);
  await quiet(() => runDecide('lesson', a.id, 'approve', { grantKey, ...good }));
  assert.equal(loadLearnings(root).learnings.find((l) => l.id === a.id).status, 'approved');
  const entry = (await digest()).find((e) => e.ref === a.id);
  assert.equal(entry.decider.role, 'pm', 'pm decide writes digest entry with undo');
  assert.equal(entry.undo.status, 'available');

  const b = proposeLearning(root, { insight: 'two' });
  await quiet(() => runDecide('lesson', b.id, 'approve', { grantKey, ...good }));
  assert.equal(process.exitCode ?? 0, 0);
  assert.equal(loadLearnings(root).learnings.find((l) => l.id === b.id).status, 'proposed', 'no grant refuses');
  const errs = [];
  const orig = console.error;
  console.error = (m) => errs.push(String(m));
  await runDecide('lesson', b.id, 'approve', { grantKey, ...good });
  console.error = orig;
  process.exitCode = 0;
  assert.ok(errs.join(' ').includes('only the PM may run this; propose it instead'), 'refusal text');

  grant(`lesson ${b.id} approve`);
  const long = 'x'.repeat(301);
  const logs = [];
  console.error = (m) => logs.push(String(m));
  await runDecide('lesson', b.id, 'approve', { grantKey, ...good, reason: long });
  console.error = orig;
  process.exitCode = 0;
  assert.ok(logs.join(' ').includes('300'), 'reason length');
  assert.equal(loadLearnings(root).learnings.find((l) => l.id === b.id).status, 'proposed');

  const pc = proposePlanChange(root, { taskId: 't1', notes: 'hi', reason: 'r' });
  grant(`plan-change ${pc.id} reject`);
  await quiet(() => runDecide('plan-change', pc.id, 'reject', { grantKey, ...good }));
  assert.equal(loadPlanChanges(root).changes.find((c) => c.id === pc.id).status, 'rejected', 'kind dispatch');

  const c = proposeLearning(root, { insight: 'three' });
  grant(`lesson ${c.id} reject`);
  const server = createMcpServer(root, grantKey);
  const out = await server._registeredTools.nativ_decide.handler(
    { kind: 'lesson', id: c.id, decision: 'reject', ...good }, {},
  );
  assert.ok(!out.isError, 'mcp tool consumes a grant');
  assert.equal(loadLearnings(root).learnings.find((l) => l.id === c.id).status, 'rejected');
  console.log('test-decide-pm: ok');
} finally {
  process.chdir(home);
  fs.rmSync(root, { recursive: true, force: true });
}
