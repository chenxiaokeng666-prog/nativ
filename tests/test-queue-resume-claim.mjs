import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defaultQueueDeps, loadQueueConfig } from '../dist/commands/queue.js';
import { acquireOrchestrator, releaseOrchestrator } from '../dist/runner/orchestrator.js';
import { QueueRunner } from '../dist/runner/queue-runner.js';

console.log('--- Starting Queue Resume Claim Tests ---');

const dirs = [];
const planOf = (dir) => JSON.parse(fs.readFileSync(path.join(dir, '.ai', 'master_plan.json'), 'utf8'));
const taskOf = (dir) => planOf(dir).milestones[0].tasks[0];

function project() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-queue-resume-')));
  dirs.push(dir);
  fs.mkdirSync(path.join(dir, '.ai'));
  fs.mkdirSync(path.join(dir, '.nativ'));
  const task = {
    id: 't1', title: 't1', description: '', assignedSubagent: 'backend', dependencies: [],
    targetFiles: ['a.ts'], status: 'pending', verificationCommand: '',
  };
  const plan = {
    version: '1.0.0', projectName: 'q', lastUpdated: new Date().toISOString(),
    overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [task] }],
  };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan));
  return dir;
}

/** Real plan and claim, a fake supervisor that records each dispatch. */
function setup() {
  const dir = project();
  acquireOrchestrator(dir, 'cli', { concurrency: 1 });
  const runs = new Map();
  const dispatched = [];
  const supervisor = {
    async dispatch(o) { dispatched.push(o); runs.set(o.taskId, { taskId: o.taskId, status: 'running' }); return {}; },
    async resume() { return {}; },
    listPaused: () => [],
    getRun: (id) => runs.get(id) ?? null,
    async abort() {},
  };
  const real = defaultQueueDeps(dir, loadQueueConfig(dir), supervisor);
  const deps = {
    ...real,
    ensureBranch: (s, id) => ({ branch: `nativ/${id}`, worktreeDir: dir }),
    block: async (id, reason) => { dispatched.push({ blocked: id, reason }); },
  };
  return { dir, runs, dispatched, runner: new QueueRunner(deps) };
}

const origLog = console.log;
const quiet = async (fn) => {
  console.log = () => {};
  try { return await fn(); } finally { console.log = origLog; }
};

try {
  // A resumed worker runs under the agent that holds the claim
  {
    const w = setup();
    await quiet(() => w.runner.tick());
    assert.equal(w.dispatched.length, 1);
    const first = w.dispatched[0].env.NATIV_AGENT_ID;
    assert.equal(taskOf(w.dir).claimedBy, first, 'the first run holds the claim');
    w.runs.get('t1').status = 'failed';
    await quiet(() => w.runner.tick());
    assert.equal(w.dispatched.length, 2, 'the stopped worker is resumed once');
    const second = w.dispatched[1].env.NATIV_AGENT_ID;
    assert.equal(second, taskOf(w.dir).claimedBy, 'the resumed run is the claim holder');
    releaseOrchestrator(w.dir);
    console.log('✔ resumed worker holds the claim');
  }

  // A claim that belongs to someone else is never taken over
  {
    const w = setup();
    await quiet(() => w.runner.tick());
    const planPath = path.join(w.dir, '.ai', 'master_plan.json');
    const plan = planOf(w.dir);
    plan.milestones[0].tasks[0].claimedBy = 'someone-else';
    fs.writeFileSync(planPath, JSON.stringify(plan));
    w.runs.get('t1').status = 'failed';
    await quiet(() => w.runner.tick());
    assert.equal(taskOf(w.dir).claimedBy, 'someone-else', 'the foreign claim is untouched');
    releaseOrchestrator(w.dir);
    console.log('✔ foreign claim left alone');
  }
} finally {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
}
console.log('--- Queue Resume Claim Tests Passed ---');
