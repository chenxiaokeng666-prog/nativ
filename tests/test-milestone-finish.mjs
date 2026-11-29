import assert from 'node:assert/strict';
import { documenterStep, archiveAndAdvance } from '../dist/runner/milestone-finish.js';

const one = [{ id: 't1', title: 'One', assignedSubagent: 'backend' }];

function make(tasks = one, archive) {
  const log = { added: [], digests: [], notes: [], sleeps: [], requests: [] };
  const deps = {
    tasks: () => tasks,
    addTask: async (_r, _m, t) => { log.added.push(t); return 'task-9'; },
    digest: (_r, e) => log.digests.push(e),
    archive: async (_r, req) => {
      log.requests.push(req);
      return archive ? archive(log.requests.length) : { archived: [] };
    },
    sleep: async (ms) => { log.sleeps.push(ms); },
    notify: (m) => log.notes.push(m),
  };
  return { deps, log };
}

const doc = { root: '.', milestoneId: 'm1', milestoneName: 'Queue', docFiles: ['README.md'] };
let { deps, log } = make();
assert.deepEqual(await documenterStep(doc, deps), { status: 'added', taskId: 'task-9' });
const t = log.added[0];
assert.equal(t.title, 'Document Queue');
assert.equal(t.assignedSubagent, 'documenter');
assert.equal(t.complexity, 'simple');
assert.equal(t.verificationCommand, 'nativ check docs README.md');
assert.match(t.description, /t1: One/);
assert.deepEqual(log.digests[0].decider, { kind: 'rule', rule: 'queue-documenter' });
assert.equal(log.digests[0].kind, 'task_add');

({ deps, log } = make([{ id: 't2', title: 'Docs', assignedSubagent: 'documenter' }]));
assert.deepEqual(await documenterStep(doc, deps), { status: 'planned', taskId: 't2' });
assert.equal(log.added.length, 0);

const arch = {
  root: '.', milestoneId: 'm1', summary: 'ok', branch: 'nativ/m1', worktreeDir: '/wt',
  regressionCommand: 'npm test',
};
({ deps, log } = make());
assert.deepEqual(await archiveAndAdvance(arch, deps), { status: 'archived', pause: false });
assert.equal(log.requests[0].cwd, '/wt');
assert.equal(log.requests[0].check, 'npm test');
assert.equal(log.notes[0], 'm1 is ready on nativ/m1. Merge it with git merge nativ/m1.');

({ deps, log } = make());
assert.equal((await archiveAndAdvance({ ...arch, pauseBetweenMilestones: true }, deps)).pause, true);

({ deps, log } = make(one, () => { throw new Error('suite failed'); }));
const failed = await archiveAndAdvance(arch, deps);
assert.equal(failed.status, 'hold');
assert.equal(failed.reason, 'check_failed');
assert.equal(log.notes.length, 0);

({ deps, log } = make(one, (n) => ({ archived: [], timedOut: n === 1 ? {} : undefined })));
assert.equal((await archiveAndAdvance(arch, deps)).status, 'archived');
assert.deepEqual(log.sleeps, [300000]);

({ deps, log } = make(one, () => ({ archived: [], timedOut: {} })));
assert.equal((await archiveAndAdvance(arch, deps)).status, 'hold');
assert.equal(log.requests.length, 2);
console.log('milestone finish ok');
