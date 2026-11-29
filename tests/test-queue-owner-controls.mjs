import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

// Run with `npx tsx tests/test-queue-owner-controls.mjs` after `npm run build`.
import { startStudioServer } from '../src/server/studio-server.ts';
import { createStudioSession } from '../src/server/studio-session.ts';
import { QueueRunner } from '../dist/runner/queue-runner.js';
import { runQueuePause } from '../dist/commands/queue.js';

setTimeout(() => {
  console.error('Owner controls suite exceeded 60s.');
  process.exit(1);
}, 60_000).unref();

process.env.GIT_CEILING_DIRECTORIES = fs.realpathSync(os.tmpdir());
process.env.NATIV_PROVIDER_CHILD = '1';

console.log('--- Queue owner controls ---');

// Pause holds dispatch while a fake run finishes; resume continues
{
  const task = (id) => ({ id, title: id, status: 'pending', dependencies: [], targetFiles: [`src/${id}.ts`], assignedSubagent: 'backend' });
  const m = { id: 'm1', name: 'One', tasks: [task('t1'), task('t2'), task('t3')] };
  let state = { v: 1, state: 'starting', host: 'cli', pid: 1, startedAt: '', heartbeatAt: '',
    concurrency: 1, stopRequested: false, stopNow: false };
  const runs = new Map();
  const log = [];
  let n = 0;
  const deps = {
    supervisor: {
      async dispatch(o) { log.push(`dispatch ${o.taskId}`); runs.set(o.taskId, { taskId: o.taskId, status: 'running' }); return {}; },
      listPaused: () => [], getRun: (id) => runs.get(id) ?? null, async abort() {},
    },
    milestone: () => m,
    store: { read: () => state, write: (p) => (state = { ...state, ...p }), release: () => { state = { ...state, state: 'stopped' }; } },
    now: () => 0, newRunId: () => `r${++n}`, model: () => 'sonnet',
    claim: async (id) => { m.tasks.find((t) => t.id === id).status = 'in_progress'; },
    reclaim: async () => {}, block: async () => {}, refreshClaim: async () => {},
    merge: () => ({ merged: true }), branchGone: () => false,
    ensureBranch: (s, id) => ({ branch: `nativ/${id}`, worktreeDir: `/wt/${id}` }),
    check: async (mm, r, rounds) => ({ status: 'pass', summary: 'ok', fixRounds: rounds }),
    documenter: async () => ({ status: 'skipped', reason: 'none' }),
    archive: async () => ({ status: 'archived', pause: false }),
    probe: async () => true, notify: () => {}, event: () => {},
  };
  const runner = new QueueRunner(deps);
  await runner.tick();
  assert.deepEqual(log, ['dispatch t1']);
  state = { ...state, pauseRequested: true };
  await runner.tick();
  assert.equal(state.state, 'paused_owner');
  m.tasks[0].status = 'completed';
  runs.get('t1').status = 'completed';
  await runner.tick();
  await runner.tick();
  assert.deepEqual(log, ['dispatch t1'], 'nothing dispatched while paused');
  assert.equal(state.state, 'paused_owner');
  state = { ...state, pauseRequested: false };
  await runner.tick();
  assert.ok(log.includes('dispatch t2'), 'resume dispatches again');
  assert.equal(state.state, 'running');
  console.log('  ok: pause holds dispatch, resume continues');
}

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-owner-')));
fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
fs.mkdirSync(path.join(dir, '.nativ'), { recursive: true });
fs.writeFileSync(path.join(dir, '.ai', 'context.md'), '# Context\n');
fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify({
  version: '1.0.0', projectName: 'q', lastUpdated: '2026-09-01T00:00:00.000Z',
  overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [] }],
}, null, 2));

const stateFile = path.join(dir, '.nativ', 'queue.json');
const now = new Date().toISOString();
fs.writeFileSync(stateFile, JSON.stringify({
  v: 1, state: 'running', host: 'cli', pid: process.pid, startedAt: now, heartbeatAt: now,
  concurrency: 2, stopRequested: false, stopNow: false,
}));
fs.mkdirSync(path.join(dir, '.nativ', 'queue.lock'));

// The CLI pause needs no key
{
  runQueuePause(dir, { json: true });
  assert.equal(JSON.parse(fs.readFileSync(stateFile, 'utf8')).pauseRequested, true);
  runQueuePause(dir, { resume: true, json: true });
  assert.equal(JSON.parse(fs.readFileSync(stateFile, 'utf8')).pauseRequested, false);
  console.log('  ok: CLI pause and resume work without a key');
}

function post(base, route, body, cookie) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const headers = { 'Content-Type': 'application/json' };
    if (cookie) headers.Cookie = cookie;
    const req = http.request(base + route, { method: 'POST', headers }, (res) => {
      let text = '';
      res.on('data', (c) => (text += c));
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(text) }));
    });
    req.on('error', reject);
    req.end(payload);
  });
}

// Keyed routes answer 403 without the cookie
{
  const human = createStudioSession();
  const studio = await startStudioServer({ port: 0, cwd: dir, connections: { dev: null, prod: null }, human });
  try {
    const base = `http://127.0.0.1:${studio.port}`;
    const routes = ['/queue/start', '/queue/stop', '/queue/pause', '/tasks/abort'];
    for (const r of routes) {
      const res = await post(base, `/api/pipeline${r}`, {});
      assert.equal(res.status, 403, r);
      assert.equal(res.body.error?.code ?? res.body.code, 'HUMAN_KEY_REQUIRED', r);
    }
    const cookie = human.cookie().split(';')[0];
    const ok = await post(base, '/api/pipeline/queue/pause', {}, cookie);
    assert.equal(ok.status, 200);
    assert.equal(JSON.parse(fs.readFileSync(stateFile, 'utf8')).pauseRequested, true);
    console.log('  ok: keyed routes answer 403 without the cookie');
  } finally {
    await studio.close?.();
  }
}

console.log('--- Queue owner controls passed ---');
process.exit(0);
