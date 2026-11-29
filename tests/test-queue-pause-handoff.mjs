import assert from 'node:assert/strict';
import { QueueRunner } from '../dist/runner/queue-runner.js';
import { PauseBook, resumePrompt } from '../dist/runner/pause-resume.js';

console.log('--- Queue owns pause notices and resumes ---');

const MIN = 60_000;
const HOUR = 60 * MIN;

/** Fake timers and notices around a PauseBook. */
function book(manual) {
  const timers = [];
  const notes = [];
  const deps = {
    now: () => 0,
    setTimer: (fn, ms) => {
      const t = { fn, ms, clear: () => {} };
      timers.push(t);
      return t;
    },
    notify: async (taskId, summary) => { notes.push({ taskId, summary }); },
    manual,
  };
  return { pauses: new PauseBook('/nowhere', deps), timers, notes };
}

const record = (taskId) => ({ taskId, status: 'running', command: 'claude', pid: 1 });
const longLimit = { limited: true, resumeAt: 3 * HOUR };

// Queue-owned: the book marks the pause but sets no timer and sends no notice.
{
  const b = book(true);
  b.pauses.pause(record('t1'), longLimit, () => assert.fail('no supervisor resume'));
  b.pauses.adopt({ ...record('t2'), status: 'paused', resumeAt: HOUR }, () => {});
  assert.equal(b.timers.length, 0, 'no timers when the queue owns resume');
  assert.equal(b.notes.length, 0, 'no supervisor notice when the queue owns resume');
  assert.deepEqual(b.pauses.list().map((r) => r.taskId), ['t1', 't2']);
  assert.equal(b.pauses.get('t1').status, 'paused');
  console.log('  ok: queue-owned pauses leave timers and notices to the queue');
}

// Default: the book keeps its own timer and notice.
{
  const b = book(false);
  b.pauses.pause(record('t1'), longLimit, () => {});
  assert.equal(b.timers.length, 1);
  assert.equal(b.notes.length, 1);
  console.log('  ok: without the option the supervisor schedules and notifies as before');
}

function task(id, files) {
  return { id, title: id, status: 'pending', dependencies: [], targetFiles: files, assignedSubagent: 'backend' };
}

/** A fake queue world with a recording supervisor. */
function world(tasks) {
  const w = { clock: 0, runs: new Map(), paused: [], notes: [], dispatches: [], resumes: [] };
  let state = { v: 1, state: 'starting', concurrency: 2, stopRequested: false, stopNow: false };
  const m = { id: 'm1', name: 'One', tasks };
  const find = (id) => tasks.find((t) => t.id === id);
  w.find = find;
  w.supervisor = {
    async dispatch(o) {
      w.dispatches.push(o);
      w.runs.set(o.taskId, { taskId: o.taskId, status: 'running' });
      return {};
    },
    async resume(id) {
      const i = w.paused.findIndex((r) => r.taskId === id);
      if (i < 0) throw Object.assign(new Error('not paused'), { code: 'TASK_NOT_PAUSED' });
      w.paused.splice(i, 1);
      w.resumes.push(id);
      w.runs.set(id, { taskId: id, status: 'running' });
      return {};
    },
    listPaused: () => [...w.paused],
    getRun: (id) => w.runs.get(id) ?? null,
    async abort() {},
  };
  let n = 0;
  w.runner = new QueueRunner({
    supervisor: w.supervisor,
    milestone: () => m,
    store: { read: () => state, write: (p) => (state = { ...state, ...p }), release: () => {} },
    now: () => w.clock,
    newRunId: () => `r${++n}`,
    model: () => 'sonnet',
    claim: async (id) => { find(id).status = 'in_progress'; },
    reclaim: async () => {},
    block: async (id) => { find(id).status = 'blocked'; },
    refreshClaim: async () => {},
    merge: () => ({ merged: true }),
    branchGone: () => false,
    ensureBranch: (s, id) => ({ branch: `nativ/${id}`, worktreeDir: `/wt/${id}` }),
    check: async () => ({ status: 'pass', summary: 'ok', fixRounds: 0 }),
    documenter: async () => ({ status: 'skipped', reason: 'none' }),
    archive: async () => ({ status: 'archived', pause: false }),
    probe: async () => true,
    notify: (event, key, summary) => w.notes.push({ event, key, summary }),
    event: () => {},
    sleep: async () => {},
  });
  w.state = () => state;
  return w;
}

// Two runs hit one limit: one notice, one resume each.
{
  const w = world([task('t1', ['a.ts']), task('t2', ['b.ts'])]);
  await w.runner.tick();
  assert.equal(w.dispatches.length, 2);
  for (const id of ['t1', 't2']) {
    const run = { taskId: id, status: 'paused', resumeAt: 3 * HOUR, pausedAt: `0${id}` };
    w.runs.set(id, run);
    w.paused.push(run);
  }
  await w.runner.tick();
  assert.equal(w.state().state, 'paused_limit');
  const notices = w.notes.filter((x) => x.event === 'queue_paused');
  assert.equal(notices.length, 1, 'exactly one queue_paused notice');
  w.clock = 3 * HOUR + MIN;
  await w.runner.tick();
  await w.runner.tick();
  assert.deepEqual(w.resumes, ['t1', 't2'], 'each paused run resumes once, oldest first');
  assert.equal(w.notes.filter((x) => x.event === 'queue_paused').length, 1);
  console.log('  ok: one limit gives one notice and one resume per run');

  // A later limit gets its own notice.
  w.runs.set('t1', { taskId: 't1', status: 'paused', resumeAt: w.clock + 3 * HOUR });
  await w.runner.tick();
  assert.equal(w.notes.filter((x) => x.event === 'queue_paused').length, 2);
  console.log('  ok: a new limit after a resume notifies again');
}

// A worker that stopped without finishing restarts with the continue prompt.
{
  const w = world([task('t1', ['a.ts'])]);
  await w.runner.tick();
  w.runs.get('t1').status = 'completed';
  await w.runner.tick();
  assert.equal(w.dispatches.length, 2);
  const restart = w.dispatches[1];
  assert.equal(restart.taskId, 't1');
  assert.equal(restart.useWorktree, true, 'same worktree');
  assert.equal(restart.prompt, resumePrompt('t1'));
  assert.equal(w.dispatches[0].prompt, undefined, 'a first dispatch uses the default prompt');
  console.log('  ok: the restart of a stopped worker sends the continue prompt');
}

console.log('--- Queue pause handoff tests passed ---');
