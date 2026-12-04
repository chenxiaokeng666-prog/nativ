import { assertNoStoreProgramStarted } from './helpers/empty-credential-store.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

console.log('--- Supervisor pause and resume at a usage limit ---');

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = (rel) => import(pathToFileURL(path.join(repoRoot, 'dist', 'runner', rel)).href);
const { AgentSupervisor } = await load('agent-supervisor.js');
const { reasonFor } = await load('activity-bridge.js');
const { RESUME_MARGIN_MS } = await load('pause-resume.js');
const { default: Anthropic } = await import('@anthropic-ai/sdk');

const RESET_EPOCH = Math.floor(Date.now() / 1000) + 3600;
const tasks = ['task-limit', 'task-dead', 'task-nosession', 'task-native'];

// Stand-in for Claude Code. argv[2] picks the behaviour of a resumed process.
const MOCK = `
import fs from 'node:fs';
const args = process.argv.slice(2);
const mode = args[0];
const resumed = args.includes('--resume');
let stdin = '';
process.stdin.on('data', (c) => (stdin += c));
process.stdin.on('end', () => {
  fs.appendFileSync('calls.jsonl', JSON.stringify({ mode, args, stdin }) + '\\n');
  const out = (e) => process.stdout.write(JSON.stringify(e) + '\\n');
  if (resumed && mode === 'dead') {
    process.stderr.write('No conversation found\\n');
    process.exit(1);
  }
  const first = !resumed && fs.readFileSync('calls.jsonl', 'utf8').split('\\n')
    .filter(Boolean).filter((l) => JSON.parse(l).mode === mode).length === 1;
  const init = { type: 'system', subtype: 'init', model: 'claude-sonnet-4-6', tools: [] };
  if (mode !== 'none') init.session_id = mode;
  out(init);
  if (first) {
    out({ type: 'result', subtype: 'error', is_error: true, api_error_status: 429, num_turns: 1,
      result: 'Claude usage limit reached|${RESET_EPOCH}', usage: {} });
    process.exit(1);
  }
  out({ type: 'result', subtype: 'success', is_error: false, num_turns: 1, result: 'done', usage: {} });
  process.exit(0);
});
`;

function createFixture() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-pause-')));
  execSync('git init', { cwd: dir, stdio: 'ignore' });
  fs.writeFileSync(path.join(dir, '.gitignore'), '.ai/\n.nativ/\nmock.mjs\ncalls.jsonl\n');
  const aiDir = path.join(dir, '.ai');
  fs.mkdirSync(path.join(aiDir, 'subagents'), { recursive: true });
  const task = (id) => ({
    id, title: `Task ${id}`, description: 'fixture', assignedSubagent: 'backend',
    dependencies: [], targetFiles: [], status: 'in_progress', verificationCommand: '', notes: '',
  });
  const plan = {
    version: '1.0.0', projectName: 'pause-fixture', lastUpdated: new Date().toISOString(),
    overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'Pause', status: 'in_progress', tasks: tasks.map(task) }],
  };
  fs.writeFileSync(path.join(aiDir, 'master_plan.json'), JSON.stringify(plan, null, 2));
  fs.writeFileSync(path.join(aiDir, 'subagents', 'backend.md'), '# Backend\n');
  fs.writeFileSync(path.join(dir, 'mock.mjs'), MOCK);
  return dir;
}

/** Fake timers: captured, fired only when the test says so. */
function fakePause() {
  const timers = [];
  const deps = {
    setTimer: (fn, ms) => {
      const t = { fn, ms, cleared: false, clear: () => (t.cleared = true) };
      timers.push(t);
      return t;
    },
    notify: async () => {},
  };
  return { deps, timers };
}

function command(dir, mode) {
  return `"${process.execPath}" "${path.join(dir, 'mock.mjs')}" ${mode} --output-format stream-json`;
}

async function waitFor(sup, taskId, status, ms = 15000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const run = sup.getRun(taskId);
    if (run && run.status === status && !sup.isRunning(taskId)) return run;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`${taskId} never reached ${status}: ${JSON.stringify(sup.getRun(taskId))}`);
}

function calls(dir, mode) {
  return fs.readFileSync(path.join(dir, 'calls.jsonl'), 'utf8').split('\n').filter(Boolean)
    .map((l) => JSON.parse(l)).filter((c) => c.mode === mode);
}

function snapshot(dir) {
  const aiDir = path.join(dir, '.ai');
  return fs.readdirSync(aiDir, { recursive: true }).sort().map((f) => {
    const file = path.join(aiDir, f);
    return fs.statSync(file).isFile() ? `${f}:${fs.readFileSync(file, 'utf8')}` : f;
  }).join('\n');
}

const dir = createFixture();
try {
  const ledgerBefore = snapshot(dir);
  const a = fakePause();
  const supA = new AgentSupervisor({ cwd: dir, pause: a.deps });

  // 1. A stream ending in a limit result pauses the run with resumeAt.
  await supA.dispatch({ taskId: 'task-limit', runnerCommand: command(dir, 'limit'), useWorktree: false });
  const paused = await waitFor(supA, 'task-limit', 'paused');
  assert.equal(paused.pauseReason, 'usage_limit');
  assert.equal(paused.sessionId, 'limit');
  assert.equal(paused.resumeAt, RESET_EPOCH * 1000 + RESUME_MARGIN_MS);
  assert.equal(paused.endedAt, null, 'a pause does not finalize the run');
  assert.ok(fs.existsSync(paused.logFile), 'the log is kept');
  const persisted = JSON.parse(fs.readFileSync(path.join(dir, '.nativ', 'runs', 'task-limit.json'), 'utf8'));
  assert.equal(persisted.status, 'paused');
  assert.equal(a.timers.length, 1);
  assert.equal(reasonFor(paused), 'usage_limit');
  // A pause runs no gate and records no spend: the governor ledger and .ai/ stay untouched.
  assert.equal(snapshot(dir), ledgerBefore);
  console.log('  ok: a limit result pauses the run with resumeAt');

  // 2. A restarted supervisor sees the persisted pause and resumes with --resume.
  supA.shutdown();
  const b = fakePause();
  const supB = new AgentSupervisor({ cwd: dir, pause: b.deps });
  assert.equal(supB.getRun('task-limit').status, 'paused');
  assert.equal(supB.listPaused().length, 1);
  assert.equal(b.timers.length, 1, 'the restored pause is re-armed');
  b.timers[0].fn();
  const done = await waitFor(supB, 'task-limit', 'completed');
  const resumedCall = calls(dir, 'limit').at(-1);
  assert.ok(resumedCall.args.includes('--resume') && resumedCall.args.includes('limit'));
  assert.match(resumedCall.stdin, /paused by a usage limit\. Continue task task-limit/);
  assert.equal(done.resumeCount, 1);
  assert.match(fs.readFileSync(done.logFile, 'utf8'), /run paused/, 'the resumed run keeps the log');
  console.log('  ok: a restarted supervisor resumes the session');

  // 3. A resumed process that fails at once is dispatched fresh in the same worktree.
  await supB.dispatch({ taskId: 'task-dead', runnerCommand: command(dir, 'dead'), useWorktree: false });
  await waitFor(supB, 'task-dead', 'paused');
  await supB.resume('task-dead');
  await waitFor(supB, 'task-dead', 'completed');
  const dead = calls(dir, 'dead');
  assert.equal(dead.length, 3);
  assert.ok(dead[1].args.includes('--resume'));
  assert.ok(!dead[2].args.includes('--resume'), 'the retry is a fresh dispatch');
  console.log('  ok: a dead session falls back to a fresh dispatch');

  // 4. No session id: resume dispatches fresh.
  await supB.dispatch({ taskId: 'task-nosession', runnerCommand: command(dir, 'none'), useWorktree: false });
  const noSession = await waitFor(supB, 'task-nosession', 'paused');
  assert.equal(noSession.sessionId, null);
  await supB.resume('task-nosession');
  await waitFor(supB, 'task-nosession', 'completed');
  assert.ok(!calls(dir, 'none').at(-1).args.includes('--resume'));
  console.log('  ok: without a session id the resume is a fresh dispatch');

  // 5. The native engine's RateLimitError pauses the run too.
  const limitError = new Anthropic.RateLimitError(429, { type: 'error' }, 'rate limited',
    new Headers({ 'retry-after': '120' }));
  const client = () => ({ beta: { messages: { stream: () => ({
    on() { return this; },
    finalMessage: async () => { throw limitError; },
  }) } } });
  const before = Date.now();
  supB.shutdown();
  const c = fakePause();
  const supC = new AgentSupervisor({ cwd: dir, pause: c.deps, defaultNativeModel: 'test-model', modelEfforts: async () => ['low', 'medium'], anthropicClientFactory: client });
  await supC.dispatch({ taskId: 'task-native', runnerEngine: 'native', useWorktree: false });
  const nativePaused = await waitFor(supC, 'task-native', 'paused');
  assert.ok(nativePaused.resumeAt >= before + 120_000 + RESUME_MARGIN_MS);
  console.log('  ok: a native RateLimitError pauses the run');

  // 6. A dead active record becomes failed host_exit.
  supC.shutdown();
  const runsDir = path.join(dir, '.nativ', 'runs');
  const stale = { ...nativePaused, status: 'running', pid: 2147480000, runId: 'stale-run' };
  fs.writeFileSync(path.join(runsDir, 'task-native.json'), JSON.stringify(stale));
  const supD = new AgentSupervisor({ cwd: dir, pause: fakePause().deps });
  const failed = supD.getRun('task-native');
  assert.equal(failed.status, 'failed');
  assert.equal(reasonFor(failed), 'host_exit');
  supD.shutdown();
  console.log('  ok: a dead active record becomes failed host_exit');

  console.log('--- Supervisor pause tests passed ---');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
assertNoStoreProgramStarted('test-supervisor-pause.mjs');
