import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import {
  resolveEscalationCase, proposePlan, applyPlanEdit, activateMilestone, archiveMilestone,
  decideChange, listReviewDigest, markDigestSeen, undoDigest,
} from '../src/app/index.ts';

console.log('--- escalation, plan, milestone and review use cases return data and never print ---');

delete process.env.NATIV_AGENT_ID;
delete process.env.NATIV_RUN_ID;

const task = (id, extra = {}) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [],
  targetFiles: [], status: 'pending', verificationCommand: '', notes: '', ...extra,
});

function makeProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-app-uc-'));
  fs.mkdirSync(path.join(dir, '.ai'));
  spawnSync('git', ['init', '-q'], { cwd: dir });
  const plan = {
    version: '1.0.0', projectName: 'app', lastUpdated: new Date().toISOString(),
    overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [
      { id: 'm1', name: 'One', status: 'in_progress', tasks: [task('t1', { status: 'blocked' }), task('t2')] },
      { id: 'm2', name: 'Two', status: 'pending', tasks: [] },
      { id: 'm3', name: 'Three', status: 'completed', tasks: [] },
    ],
  };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan, null, 2));
  return dir;
}

async function silent(fn) {
  const writes = [];
  const saved = [process.stdout.write, process.stderr.write, console.log, console.error, console.warn];
  const spy = (...a) => { writes.push(String(a[0])); return true; };
  process.stdout.write = spy; process.stderr.write = spy;
  console.log = spy; console.error = spy; console.warn = spy;
  try {
    return await fn();
  } finally {
    [process.stdout.write, process.stderr.write, console.log, console.error, console.warn] = saved;
    assert.deepEqual(writes, [], `a use case printed: ${writes.join('|')}`);
  }
}

const dir = makeProject();
const planOf = () => JSON.parse(fs.readFileSync(path.join(dir, '.ai', 'master_plan.json'), 'utf8'));

// activateMilestone
const act = await silent(() => activateMilestone({ root: dir, id: 'm2' }));
assert.deepEqual([act.ok, act.id], [true, 'm2']);
assert.equal(planOf().activeMilestoneId, 'm2');
assert.equal((await silent(() => activateMilestone({ root: dir, id: 'zz' }))).code, 'not_found');
assert.equal((await silent(() => activateMilestone({ root: dir, id: 'm3' }))).code, 'closed');
assert.equal(planOf().activeMilestoneId, 'm2', 'refusals write nothing');

// plan edit and propose
const noReason = await silent(() => applyPlanEdit(dir, { taskId: 't2', notes: 'x' }));
assert.equal(noReason.ok, false);
const edited = await silent(() => applyPlanEdit(dir, { taskId: 't1', release: true, notes: 'go', reason: 'unblock' }));
assert.equal(edited.ok, true);
assert.equal(planOf().milestones[0].tasks[0].status, 'pending');
const noTask = await silent(() => proposePlan(dir, { taskId: 'nope', notes: 'x', reason: 'why' }));
assert.equal(noTask.ok, false);
const proposed = await silent(() => proposePlan(dir, { taskId: 't2', notes: 'new note', reason: 'why' }));
assert.equal(proposed.ok, true);

// review decisions
const missing = await silent(() => decideChange(dir, 'pc-999', 'approved'));
assert.equal(missing.ok, false);
const decided = await silent(() => decideChange(dir, proposed.change.id, 'rejected', { via: 'cli' }));
assert.equal(decided.ok, true);
assert.equal(decided.change.status, 'rejected');

// digest
const digest = await silent(() => listReviewDigest(dir));
assert.equal(digest.ok, true);
assert.ok(Array.isArray(digest.entries));
assert.equal((await silent(() => markDigestSeen(dir, 'all'))).ok, true);
assert.equal((await silent(() => undoDigest(dir, 'nope'))).ok, false);
const entry = digest.entries.find((e) => e.kind === 'plan_change');
if (entry) assert.equal((await silent(() => undoDigest(dir, entry.id))).ok !== undefined, true);

// escalation
const noEsc = await silent(() => resolveEscalationCase({ root: dir, escalationId: 'esc-1', notes: 'n' }));
assert.deepEqual([noEsc.ok, noEsc.code], [false, 'refused']);

// archive refusals (no suite runs)
const both = await silent(() => archiveMilestone({ root: dir, ids: ['m3'], summary: 'a', summaries: { m3: 'b' } }));
assert.equal(both.ok, false);
const many = await silent(() => archiveMilestone({ root: dir, ids: ['m2', 'm3'], summary: 'a' }));
assert.equal(many.ok, false);
const badTimeout = await silent(() => archiveMilestone({ root: dir, ids: ['m3'], summary: 'a', timeout: -1 }));
assert.equal(badTimeout.ok, false);

// escalation success: release a blocked task and record it in the digest
const escDir = makeProject();
fs.writeFileSync(path.join(escDir, '.ai', 'escalation.json'), JSON.stringify({
  version: '1', projectName: 'app',
  escalations: [{ id: 'esc-1', taskId: 't1', type: 'schema_flaw', summary: 's', status: 'pending_review' }],
}));
const resolved = await silent(() => resolveEscalationCase({
  root: escDir, escalationId: 'esc-1', notes: 'fixed', release: true,
}));
assert.deepEqual([resolved.ok, resolved.released, resolved.escalation.id], [true, true, 'esc-1']);
const escPlan = JSON.parse(fs.readFileSync(path.join(escDir, '.ai', 'master_plan.json'), 'utf8'));
assert.equal(escPlan.milestones[0].tasks[0].status, 'pending');
const escSaved = JSON.parse(fs.readFileSync(path.join(escDir, '.ai', 'escalation.json'), 'utf8'));
assert.notEqual(escSaved.escalations[0].status, 'pending_review');
const escDigest = await silent(() => listReviewDigest(escDir));
assert.ok(escDigest.entries.some((e) => e.kind === 'escalation' && e.ref === 'esc-1'));

// archive success with a trivial suite
const arcDir = makeProject();
const arcPlanFile = path.join(arcDir, '.ai', 'master_plan.json');
const arcPlan = JSON.parse(fs.readFileSync(arcPlanFile, 'utf8'));
arcPlan.milestones[1].status = 'completed';
arcPlan.milestones[1].tasks = [task('t9', { status: 'completed' })];
fs.writeFileSync(arcPlanFile, JSON.stringify(arcPlan, null, 2));
const archived = await silent(() => archiveMilestone({
  root: arcDir, ids: ['m2'], summary: 'done', check: 'node -e 0',
}));
assert.deepEqual([archived.ok, archived.archived?.[0]?.id], [true, 'm2']);
assert.ok(JSON.parse(fs.readFileSync(arcPlanFile, 'utf8')).milestones.find((m) => m.id === 'm2').archived);

// the spy catches a printing use case
let caught = false;
try { await silent(() => console.log('oops')); } catch { caught = true; }
assert.ok(caught, 'the spy must fail when something prints');

console.log('✔ use cases verified');
