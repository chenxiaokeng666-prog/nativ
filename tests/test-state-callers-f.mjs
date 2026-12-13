// Review, task lifecycle, task text, runner limit and triage run use external state from every root.
// Review decision commands are human-only, so the underlying digest functions are tested instead.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeExternalProject, git } from './helpers/external-project.mjs';

// Stay offline: no provider keys, and a provider child never starts another provider.
// Triage then uses the offline rules engine instead of a real model call.
for (const k of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY',
  'NATIV_ANTHROPIC_API_KEY', 'NATIV_OPENAI_API_KEY', 'NATIV_GEMINI_API_KEY']) delete process.env[k];
process.env.NATIV_PROVIDER_CHILD = '1';

const p = makeExternalProject();
process.env.NATIV_HOME = p.home;
process.env.NATIV_AGENT_ID = 'worker-f';
delete process.env.NATIV_RUN_ID;
const state = await import('../src/modules/state/index.ts');
const review = await import('../src/commands/review.ts');
const digest = await import('../src/core/review-digest.ts');
const life = await import('../src/commands/task/task-lifecycle.ts');
const text = await import('../src/app/task-text.ts');
const limit = await import('../src/runner/limit.ts');
const triage = await import('../src/runner/triage-run.ts');
const inbox = await import('../src/core/inbox.ts');
const guards = await import('../src/modules/guards/index.ts');

const st = state.resolveState(p.repo);
const task = (id) => ({ id, title: id, description: 'd', assignedSubagent: 'backend',
  dependencies: [], targetFiles: ['a.ts'], status: 'pending', verificationCommand: 'true' });
const planFile = state.statePath(st, 'plan');
fs.mkdirSync(path.dirname(planFile), { recursive: true });
fs.writeFileSync(planFile, JSON.stringify({ projectName: 'x', milestones: [{
  id: 'm1', title: 'm', status: 'active', tasks: ['t1', 't2', 't3', 't4'].map(task) }] }));
const escFile = state.statePath(st, 'escalations');
const esc = (id) => ({ id, taskId: 't1', type: 'schema_flaw', summary: 's', status: 'pending_review' });
fs.writeFileSync(escFile, JSON.stringify({ escalations: ['esc-01', 'esc-02', 'esc-03'].map(esc) }));
const settingsFile = state.statePath(st, 'config');

fs.mkdirSync(path.join(p.repo, 'sub'));
const wt = path.join(p.tmp, 'wt');
git(p.repo, 'worktree', 'add', '-q', wt, '-b', 'w');
const dirs = [p.repo, path.join(p.repo, 'sub'), wt];
const planStatus = (id) => JSON.parse(fs.readFileSync(planFile, 'utf8'))
  .milestones[0].tasks.find((t) => t.id === id).status;

const lines = [];
const origLog = console.log;
const origErr = console.error;
console.log = (...a) => lines.push(a.join(' '));
console.error = (...a) => lines.push(a.join(' '));
process.exitCode = 0;
try {
  // Review: digest write (append, mark seen) and read (list command) from each root.
  const entry = (n) => ({ kind: 'lesson', ref: `l${n}`, summary: `sum ${n}`,
    decision: 'approved', decider: 'person' });
  for (const [i, dir] of dirs.entries()) {
    const added = digest.appendDigest(dir, entry(i));
    assert.equal(added.ok, true, `digest append from ${dir}`);
    lines.length = 0;
    review.runDigestList(dir, { json: true });
    const listed = JSON.parse(lines.join('\n'));
    assert.equal(listed.entries.length, i + 1, `digest list from ${dir}`);
  }
  assert.equal(digest.markSeen(dirs[1], 'all', 'tester').ok, true, 'markSeen from subfolder');
  assert.equal(digest.listDigest(wt, {}).ok, true);
  assert.ok(fs.existsSync(digest.digestPath(p.repo)), 'digest in external state');

  // Task lifecycle: plan reads and writes, unlock removal, inbox read.
  await life.runTaskStart('t1', wt, {});
  assert.equal(planStatus('t1'), 'in_progress', 'start from worktree wrote plan');
  await life.runTaskBlock('t1', 'because', path.join(p.repo, 'sub'));
  assert.equal(planStatus('t1'), 'blocked', 'block from subfolder wrote plan');
  for (const [i, dir] of dirs.entries()) {
    const id = `t${i + 2}`;
    guards.addTaskUnlock(dir, id, 'r', 'tester');
    assert.equal(guards.isTaskUnlocked(p.repo, id), true, `unlock stored from ${dir}`);
    await life.runTaskUnlock(id, dir, { revoke: true });
    assert.equal(guards.isTaskUnlocked(p.repo, id), false, `revoke from ${dir}`);
  }
  for (const dir of dirs) {
    inbox.postMessage(p.repo, 'worker-f', `hello ${dir.length}`);
    const got = text.takeInboxLines(dir, 'worker-f');
    assert.equal(got.length, 1, `inbox read from ${dir}`);
    assert.equal(text.takeInboxLines(dir, 'worker-f').length, 0, 'delivered once');
  }

  // Runner limit: cooldown read from settings in external state.
  fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
  fs.writeFileSync(settingsFile, JSON.stringify({ limits: { cooldownMinutes: { claude: 7 } } }));
  for (const dir of dirs) {
    assert.equal(limit.readCooldownMs(dir, 'claude'), 7 * 60_000, `cooldown from ${dir}`);
  }

  // Triage run: reads pending escalations and writes the evaluation back, per root.
  const ids = ['esc-01', 'esc-02', 'esc-03'];
  for (const [i, dir] of dirs.entries()) {
    const out = { write: () => true };
    const res = await triage.runTriage(ids[i], dir, {
      json: true, output: out, liaison: { provider: 'gemini' } });
    assert.equal(res.length, 1, `triage ran from ${dir}`);
    assert.equal(res[0].escalationId, ids[i]);
    assert.ok(res[0].evaluation, 'evaluation produced');
  }
  const saved = JSON.parse(fs.readFileSync(escFile, 'utf8'));
  assert.deepEqual(saved.escalations.map((e) => Boolean(e.triage)), [true, true, true],
    'triage wrote to external escalation file');
} finally {
  console.log = origLog;
  console.error = origErr;
}
for (const d of [p.repo, wt]) {
  assert.equal(fs.existsSync(path.join(d, '.ai')), false, `no .ai in ${d}`);
  assert.equal(fs.existsSync(path.join(d, '.nativ')), false, `no .nativ in ${d}`);
}
p.cleanup();
console.log('state callers f ok');
