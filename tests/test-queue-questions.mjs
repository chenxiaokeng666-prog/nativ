import assert from 'node:assert/strict';
import { QueueRunner } from '../dist/runner/queue-runner.js';
import { buildQuestionPacket, runQuestionPm } from '../dist/runner/role-run.js';

console.log('--- Starting Queue Question Tests ---');

const pending = { id: 'q1', question: 'Which table?', askedAt: 'now', askedBy: 'w' };

function world(opts = {}) {
  const t1 = { id: 't1', title: 't1', status: 'pending', dependencies: [], targetFiles: ['a'], assignedSubagent: 'backend' };
  const t2 = { id: 't2', title: 't2', status: 'pending', dependencies: [], targetFiles: ['b'], assignedSubagent: 'backend' };
  const m = { id: 'm1', name: 'm1', tasks: [t1, t2] };
  const w = { log: [], runs: new Map(), pmResult: opts.pm ?? 'done' };
  let state = { v: 1, state: 'starting', host: 'cli', pid: 1, startedAt: '', heartbeatAt: '',
    concurrency: 1, stopRequested: false, stopNow: false };
  let n = 0;
  w.t1 = t1;
  w.supervisor = {
    async dispatch(o) { w.log.push(`dispatch ${o.taskId}${o.prompt ? ' prompt' : ''}`); w.last = o; w.runs.set(o.taskId, { taskId: o.taskId, status: 'running' }); return {}; },
    async resume(id) {
      if (opts.noResume) throw Object.assign(new Error('x'), { code: 'TASK_NOT_PAUSED' });
      w.log.push(`resume ${id}`); w.runs.set(id, { taskId: id, status: 'running' }); return {};
    },
    listPaused: () => [], getRun: (id) => w.runs.get(id) ?? null, async abort() {},
  };
  w.deps = {
    supervisor: w.supervisor, milestone: () => m,
    store: { read: () => state, write: (p) => (state = { ...state, ...p }), release: () => {} },
    now: () => 0, newRunId: () => `r${++n}`, model: () => 'sonnet',
    claim: async (id) => { w.log.push(`claim ${id}`); m.tasks.find((t) => t.id === id).status = 'in_progress'; },
    reclaim: async () => {}, block: async (id, r) => { w.log.push(`block ${id}`); },
    refreshClaim: async () => {}, merge: () => ({ merged: true }), branchGone: () => false,
    ensureBranch: (s, id) => ({ branch: `b/${id}`, worktreeDir: `/wt/${id}` }),
    check: async () => ({ status: 'pass', summary: 'ok', fixRounds: 0 }),
    documenter: async () => ({ status: 'skipped', reason: 'n' }),
    archive: async () => ({ status: 'archived', pause: false }),
    probe: async () => true, notify: () => {}, event: () => {},
    questions: {
      answers: () => [{ question: 'Which table?', answer: 'users' }],
      pm: async (task, p) => { w.log.push(`pm ${task.id} ${p.id}`); return w.pmResult; },
    },
  };
  w.runner = new QueueRunner(w.deps);
  return w;
}

// A worker that stopped with a pending question
async function asked(w) {
  await w.runner.tick();
  w.t1.pendingQuestion = pending;
  w.runs.get?.('t1');
  w.runs.set('t1', { taskId: 't1', status: 'completed' });
}

{
  const w = world();
  await asked(w);
  await w.runner.tick();
  assert.ok(w.log.includes('dispatch t2'), 'slot freed for the next task');
  assert.equal(w.log.filter((l) => l === 'dispatch t1').length, 1, 'no new worker for t1');
  assert.ok(!w.log.some((l) => l.startsWith('block')));
  console.log('ok pending question is a wait state');
}

{
  const w = world();
  await asked(w);
  await w.runner.tick();
  await w.runner.tick();
  assert.equal(w.log.filter((l) => l.startsWith('pm')).length, 1, 'pm run starts once');
  const packet = buildQuestionPacket({
    question: 'Which table?', task: { id: 't1', title: 't1' }, slices: ['SLICE-X'],
    lessons: ['LESSON-Y'], answers: [{ question: 'Q0', answer: 'A0' }],
  });
  for (const s of ['Which table?', 't1', 'SLICE-X', 'LESSON-Y', 'A0']) assert.ok(packet.includes(s), s);
  let prompt = '';
  const res = await runQuestionPm({
    root: process.cwd(), task: { id: 't1', title: 't1' }, pending, slices: [], lessons: [],
  }, async (input) => { prompt = input.prompt; return { status: 'done', text: 'ok' }; });
  assert.ok(prompt.includes('Which table?'));
  assert.equal(res, 'done');
  console.log('ok pm run gets the packet');
}

for (const noResume of [false, true]) {
  const w = world({ noResume });
  await asked(w);
  await w.runner.tick();
  await w.runner.tick();
  delete w.t1.pendingQuestion;
  await w.runner.tick();
  if (noResume) {
    assert.equal(w.log.filter((l) => l === 'dispatch t1 prompt').length, 1, 'restart');
    assert.ok(w.last.prompt.includes('users'), 'answers in the prompt');
  } else {
    assert.ok(w.log.includes('resume t1'));
  }
}
console.log('ok resume or restart with answer');

{
  const w = world({ pm: 'escalated' });
  await asked(w);
  for (let i = 0; i < 4; i++) await w.runner.tick();
  assert.equal(w.log.filter((l) => l.startsWith('pm')).length, 1);
  assert.ok(!w.log.includes('resume t1'));
  assert.equal(w.log.filter((l) => l === 'dispatch t1').length, 1);
  console.log('ok pm escalation keeps waiting');
}

console.log('--- Queue Question Tests Passed ---');
