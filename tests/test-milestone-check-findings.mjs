import assert from 'node:assert/strict';
import { checkMilestone, fixLinks } from '../dist/runner/milestone-check.js';

const bad = { failed: 2, tasks: [
  { taskId: 't1', result: { success: false, command: 'x', exitCode: 1 } },
  { taskId: 't2', result: { success: false, command: 'y', exitCode: 1 } },
] };
const verdict = { verdict: 'fail', summary: 'bad', findings: [
  { taskId: 't1', kind: 'defect', severity: 'high', file: 'a.ts' },
  { taskId: 't3', kind: 'style', severity: 'low' },
] };
assert.deepEqual(fixLinks(['t1', 't2'], verdict), ['t1:finding', 't3:finding', 't2:regression']);

const task = {
  title: 'Fix', description: 'd', assignedSubagent: 'backend', targetFiles: ['src/a.ts'],
  verificationCommand: 'npm test', acceptanceCriteria: ['ok'], complexity: 'simple',
};
const filed = [];
const seen = [];
const deps = {
  verify: async () => bad,
  role: async () => ({ status: 'done', text: `VERDICT ${JSON.stringify(verdict)}` }),
  architect: async () => JSON.stringify({ tasks: [task] }),
  addTask: async (_r, _m, _t, fixes) => { seen.push(fixes); return 'task-90'; },
  file: (_root, f) => filed.push(f),
  digest: () => {},
};
const out = await checkMilestone({
  root: '.', cwd: '.', milestoneId: 'm1', tasksSummary: '', baseRef: 'a', branch: 'b', fixRounds: 0,
}, deps);
assert.equal(out.status, 'fixing');
assert.equal(filed.length, 2);
assert.deepEqual(seen[0], ['t1:finding', 't3:finding', 't2:regression']);
console.log('milestone-check findings ok');
