// H9 on the architect's direct paths, and the web guard's failure handling.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { editPlanDirect, isRefusal } from '../dist/core/plan-changes.js';
import { resolveEscalation } from '../dist/core/architect-edits.js';
import { checkWebCall } from '../dist/core/web-guard.js';

const task = (id) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: ['a.ts'],
  status: 'blocked', verificationCommand: 'true',
});
function setup(esc) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-h9-'));
  fs.mkdirSync(path.join(root, '.ai'));
  fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify({
    version: '1.0.0', projectName: 'd', lastUpdated: 'x', overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [task('t1')] }],
  }));
  fs.writeFileSync(path.join(root, '.ai', 'escalation.json'), JSON.stringify({
    version: '1', projectName: 'd', lastUpdated: 'x',
    escalations: [{ id: 'e1', taskId: 't1', type: 'schema_flaw', details: 'x', status: 'pending_review', ...esc }],
  }));
  return root;
}
const owner = { classification: 'REQUIRE_HUMAN_DECISION' };
const saved = { ...process.env };
try {
  delete process.env.NATIV_RUN_ID;
  process.env.NATIV_AGENT_ID = 'me';
  const edit = (r, extra) => editPlanDirect(r, { taskId: 't1', reason: 'why', ...extra });

  for (const extra of [{ release: true }, { addTargetFiles: ['b.ts'] }]) {
    const held = edit(setup(owner), extra);
    assert.equal(isRefusal(held), true);
    assert.match(held.message, /only the owner can decide/);
    assert.equal(isRefusal(edit(setup({}), extra)), false);
  }
  assert.equal(isRefusal(edit(setup(owner), { notes: 'n' })), false);

  const res = resolveEscalation(setup(owner), { escalationId: 'e1', notes: 'ok', release: true });
  assert.equal(res.ok, false);
  assert.match(res.message, /owner/);
  assert.equal(resolveEscalation(setup({}), { escalationId: 'e1', notes: 'ok', release: true }).ok, true);

  // web guard: unreadable config uses the default and says so; failed git falls back to .git/config
  const proj = setup({});
  fs.mkdirSync(path.join(proj, '.nativ'));
  fs.writeFileSync(path.join(proj, '.nativ', 'config.json'), '{ bad');
  const r = checkWebCall(proj, 'WebSearch', { query: 'react hooks' }, { git: () => null });
  assert.equal(r.allow, true);
  assert.match(r.note, /unreadable/);
  fs.mkdirSync(path.join(proj, '.git'));
  fs.writeFileSync(path.join(proj, '.git', 'config'), '[remote "origin"]\n\turl = https://x.com/zorbco/gadgetry.git\n');
  const leak = checkWebCall(proj, 'WebSearch', { query: 'gadgetry error' });
  assert.equal(leak.allow, false);
  assert.equal(leak.check, 'identity');
} finally {
  process.env = saved;
}
console.log('h9 paths ok');
