import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';

// Run with `npx tsx tests/test-studio-transcript-api.mjs`.
import { startStudioServer } from '../src/server/studio-server.ts';

console.log('--- Studio lane transcripts, kinds filter and worktree fields ---');

setTimeout(() => {
  console.error('Studio transcript suite exceeded 60s.');
  process.exit(1);
}, 60_000).unref();

process.env.GIT_CEILING_DIRECTORIES = fs.realpathSync(os.tmpdir());
process.env.NATIV_PROVIDER_CHILD = '1';

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-transcript-api-')));
const git = (args, cwd = dir) => execSync(`git ${args}`, { cwd, stdio: 'ignore' });

function setup() {
  fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
  const task = {
    id: 'task-a', title: 'A', description: 'A', assignedSubagent: 'backend', dependencies: [],
    targetFiles: ['a.txt'], status: 'in_progress', verificationCommand: 'node -e "0"', notes: '',
  };
  const plan = {
    version: '1.0.0', projectName: 'transcript-fixture', lastUpdated: '2026-09-01T00:00:00.000Z',
    overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [task] }],
  };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan), 'utf8');
  git('init -q');
  fs.writeFileSync(path.join(dir, 'README.md'), '# fixture\n', 'utf8');
  git('add README.md');
  git('-c user.name=T -c user.email=t@nativ.dev -c commit.gpgsign=false commit -q -m init');
  git('worktree add -q .worktrees/task-task-a -b agent/task-task-a');
  fs.writeFileSync(path.join(dir, '.worktrees', 'task-task-a', 'new.txt'), 'one\n', 'utf8');
  const runs = path.join(dir, '.nativ', 'runs', 'transcripts');
  fs.mkdirSync(runs, { recursive: true });
  const at = '2026-09-01T00:00:00.000Z';
  const lines = [
    { v: 2, seq: 1, at, step: 1, kind: 'brief', text: 'go' },
    { v: 2, seq: 2, at, step: 2, kind: 'tool', tool: 'Edit', target: 'a.txt', ok: true },
    { v: 2, seq: 3, at, step: 3, kind: 'say', text: 'done' },
  ];
  const body = lines.map((l) => JSON.stringify(l)).join('\n') + '\n';
  fs.writeFileSync(path.join(runs, 'lane-1.jsonl'), body);
}

async function call(base, route) {
  const res = await fetch(`${base}${route}`);
  return { status: res.status, body: await res.json() };
}

setup();
const handle = await startStudioServer({ port: 0, cwd: dir, connections: { dev: null, prod: null } });
try {
  const base = handle.url;
  const all = await call(base, '/api/pipeline/transcripts/lane?id=lane-1');
  assert.equal(all.status, 200);
  assert.equal(all.body.events.length, 3);
  const only = await call(base, '/api/pipeline/transcripts/lane?id=lane-1&kinds=tool,say');
  assert.deepEqual(only.body.events.map((e) => e.kind), ['tool', 'say']);
  const after = await call(base, '/api/pipeline/transcripts/lane?id=lane-1&after=2');
  assert.deepEqual(after.body.events.map((e) => e.seq), [3]);
  console.log('✔ lane transcript honours kinds and after');

  const missing = await call(base, '/api/pipeline/transcripts/lane?id=nope');
  assert.equal(missing.status, 404);
  assert.equal(missing.body.code, 'TRANSCRIPT_NOT_FOUND');
  const badKind = await call(base, '/api/pipeline/transcripts/lane?id=lane-1&kinds=bogus');
  assert.equal(badKind.status, 400);
  assert.equal(badKind.body.code, 'VALIDATION_ERROR');
  console.log('✔ lane transcript rejects unknown lanes and kinds');

  const { body } = await call(base, '/api/pipeline/worktrees');
  const row = body.worktrees.find((w) => w.taskId === 'task-a');
  assert.ok(row, 'the agent worktree is listed');
  assert.equal(row.agent, 'backend');
  assert.equal(row.filesChanged, 1);
  assert.equal(typeof row.aheadOfDev, 'number');
  assert.ok(['working', 'checking', 'ready'].includes(row.state));
  assert.equal(row.state, 'working');
  console.log('✔ worktree rows carry agent, files, ahead count and state');
} finally {
  await handle.close?.();
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log('All transcript API checks passed.');
process.exit(0);
