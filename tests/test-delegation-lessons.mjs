// A held lesson is decided by the PM through nativ decide only under an active lesson delegation.
import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { decideProposal } from '../dist/app/decide.js';
import { mintGrant } from '../dist/core/grants.js';
import { grantDelegation, revokeDelegation } from '../dist/core/delegation.js';
import { proposeLearning, loadLearnings, stampLearningReview } from '../dist/core/learnings.js';
import { writeAgreement } from '../dist/core/plan-agreement.js';
import { listDigest } from '../dist/core/review-digest.js';
import { resolveState, statePath } from '../dist/modules/state/index.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'delegation-lessons-'));
fs.mkdirSync(path.join(root, '.ai'));
fs.mkdirSync(path.join(root, '.nativ'));
const task = {
  id: 't1', title: 't1', description: '', assignedSubagent: 'backend', dependencies: [],
  targetFiles: ['src/a.ts'], status: 'pending', verificationCommand: 'true', notes: '',
};
fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify({
  version: '1.0.0', projectName: 'demo', lastUpdated: '2026-01-01T00:00:00.000Z',
  overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [task] }],
}));
fs.writeFileSync(path.join(root, 'plan.md'), 'plan');
writeAgreement(root, {
  planHash: 'h', milestoneIds: ['m1'], taskIds: { m1: ['t1'] },
  goals: [{ id: 'G1', text: 'src work', areas: ['src/**'] }], at: 'now', by: 'human',
});
const good = { goal: 'G1', serves: 't1', source: 'plan:plan.md', risk: 'low', reason: 'ok' };
const dir = statePath(resolveState(root), 'grants');
const grantKey = () => 'test-key';

function heldLesson(insight) {
  const l = proposeLearning(root, { insight });
  stampLearningReview(root, l.id, {
    id: 'r1', at: 'now', role: 'architect', model: 'o', verdict: 'human',
    reason: 'unclear-answer', held: true,
  });
  return l.id;
}
function decide(id, decision) {
  const args = `lesson ${id} ${decision}`;
  mintGrant({ dir, verb: 'decide', args, caller: 'pm', sessionId: 's', keyProvider: grantKey });
  return decideProposal({ kind: 'lesson', id, decision, dir: root, grantKey, args, ...good });
}
const status = (id) => loadLearnings(root).learnings.find((l) => l.id === id).status;

const a = heldLesson('one');
const refused = decide(a, 'approve');
assert.equal(refused.failed, true);
assert.match(refused.lines[0].text, /held for the owner/);
assert.equal(status(a), 'proposed');

const rec = grantDelegation(root, { by: 'owner', scope: ['lesson'] });
const done = decide(a, 'approve');
assert.equal(done.failed, false);
const lesson = loadLearnings(root).learnings.find((l) => l.id === a);
assert.equal(lesson.status, 'approved');
assert.equal(lesson.decider.delegationId, rec.id);
const entry = (await listDigest(root)).value.entries.find((e) => e.ref === a);
assert.equal(entry.decider.delegationId, rec.id);
assert.equal(entry.undo.status, 'available');

const b = heldLesson('two');
assert.equal(decide(b, 'reject').failed, false);
assert.equal(status(b), 'rejected');

const c = heldLesson('three');
revokeDelegation(root);
assert.match(decide(c, 'approve').lines[0].text, /held for the owner/);
assert.equal(status(c), 'proposed');
console.log('delegation lessons ok');
