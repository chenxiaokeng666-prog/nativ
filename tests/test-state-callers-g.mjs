// Event log, scorecard rollup and watermark, task verifier and isolation use external state.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
for (const k of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY',
  'NATIV_ANTHROPIC_API_KEY', 'NATIV_OPENAI_API_KEY', 'NATIV_GEMINI_API_KEY']) delete process.env[k];
process.env.NATIV_PROVIDER_CHILD = '1';
import { makeExternalProject, git } from './helpers/external-project.mjs';

const p = makeExternalProject();
process.env.NATIV_HOME = p.home;
process.env.NATIV_AGENT_ID = 'worker-g';
process.env.VERIFY_PROBE = 'probe-ok';
const state = await import('../src/modules/state/index.ts');
const sw = await import('../src/modules/settings/settings-write.ts');
const log = await import('../src/core/activity/event-log.ts');
const roll = await import('../src/core/scorecard/rollup.ts');
const mark = await import('../src/core/scorecard/watermark.ts');
const tv = await import('../src/core/verifier/task-verifier.ts');
const iso = await import('../src/core/verifier/isolation.ts');

const st = state.resolveState(p.repo);
// Seed the plan and settings in external state only.
const task = {
  id: 't1', title: 'probe', status: 'pending', targetFiles: ['probe.cjs'],
  verificationCommand: 'node probe.cjs',
};
const planFile = state.statePath(st, 'plan');
fs.mkdirSync(path.dirname(planFile), { recursive: true });
fs.writeFileSync(planFile, JSON.stringify({
  projectName: 'x', milestones: [{ id: 'm1', name: 'M', tasks: [task] }],
}));
const cfgFile = sw.projectConfigPath(p.repo);
fs.mkdirSync(path.dirname(cfgFile), { recursive: true });
fs.writeFileSync(cfgFile, JSON.stringify({
  profile: 'solo', verifyIsolation: 'clean', verifyEnv: ['VERIFY_PROBE'], verifyLinks: [],
}));
fs.writeFileSync(path.join(p.repo, 'probe.cjs'),
  "const fs=require('fs');process.stdout.write(['ai:'+fs.existsSync('.ai'),'nativ:'"
  + "+fs.existsSync('.nativ'),'env:'+process.env.VERIFY_PROBE,'cwd:'+process.cwd()].join(';'));\n");
git(p.repo, 'add', 'probe.cjs');
git(p.repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'probe');

fs.mkdirSync(path.join(p.repo, 'sub'));
const wt = path.join(p.tmp, 'wt');
git(p.repo, 'worktree', 'add', '-q', wt, '-b', 'w');
const dirs = [p.repo, path.join(p.repo, 'sub'), wt];
const norm = (s) => path.resolve(s).toLowerCase();

for (const dir of dirs) {
  // Event log: write then read from each root.
  const ev = { v: 1, at: new Date().toISOString(), source: 'cli', kind: 'task',
    lane: { id: 'l' }, task: { id: `t-${path.basename(dir)}`, via: 'env' }, data: { action: 'start' } };
  assert.equal(log.appendEvent(dir, ev), true, `append from ${dir}`);
  assert.ok(log.listSegments(log.eventsDir(dir)).length >= 1, `segments from ${dir}`);
  const ids = log.readEvents(dir).events.map((e) => e.task?.id);
  assert.ok(ids.includes(`t-${path.basename(dir)}`), `event read back from ${dir}`);
}
// Rollup write (refresh) and read; watermark read.
const tasks = [{ id: 't-repo', milestoneId: 'm1', targetFiles: [] }];
for (const dir of dirs) {
  assert.equal(roll.refreshRollup(dir, tasks), true, `refresh from ${dir}`);
  assert.equal(norm(roll.rollupPath(dir)), norm(state.statePath(st, 'scorecard')), 'rollup path');
  assert.ok(roll.readRollup(dir), `rollup read from ${dir}`);
  const through = log.listSegments(log.eventsDir(p.repo)).at(-1);
  assert.equal(mark.readCoveredThrough(dir), through, `watermark from ${dir}`);
}
assert.ok(fs.existsSync(state.statePath(st, 'scorecard')), 'rollup in external state');

// Task verifier: plan read from each root; clean copy still finds plan and settings.
for (const dir of dirs) {
  const loaded = tv.loadMasterPlan(dir);
  assert.ok(loaded.plan, `plan loaded from ${dir}`);
  assert.equal(norm(loaded.planPath), norm(planFile));
  const one = await tv.verifyTask('t1', dir, { timeout: 60000 });
  assert.equal(one.result.success, true, `verifyTask ${dir}: ${one.result.error}`);
  const batch = await tv.verifyBatch(dir, { taskId: 't1', isolation: 'clean', timeout: 60000 });
  assert.equal(batch.passed, 1, `clean batch from ${dir}: ${JSON.stringify(batch.tasks[0].result)}`);
  const out = batch.tasks[0].result.stdout;
  assert.match(out, /ai:false;nativ:false/, 'no state copied into the clean tree');
  assert.match(out, /env:probe-ok/, 'verifyEnv from external settings reached the clean run');
  const cwd = /cwd:(.*)$/.exec(out)[1];
  assert.notEqual(norm(cwd), norm(dir), 'ran in a copy');
}
// Isolation directly: settings come from external state, the copy has no in-tree state.
for (const dir of dirs) {
  const plan = await iso.openIsolation(dir, dir, 'clean');
  try {
    assert.equal(plan.mode, 'clean', `clean tree from ${dir}`);
    assert.equal(plan.env.VERIFY_PROBE, 'probe-ok', 'verifyEnv read from external settings');
    assert.equal(fs.existsSync(path.join(plan.dir, '.ai')), false, 'no .ai in clean tree');
    assert.equal(fs.existsSync(path.join(plan.dir, '.nativ')), false, 'no .nativ in clean tree');
    const res = await iso.runInPlan(task, { cwd: dir, configDir: dir }, plan);
    assert.equal(res.success, true);
    assert.match(res.stdout, /ai:false;nativ:false/);
  } finally {
    await plan.dispose?.();
  }
}
for (const d of [p.repo, wt]) {
  assert.equal(fs.existsSync(path.join(d, '.ai')), false, `no .ai in ${d}`);
  assert.equal(fs.existsSync(path.join(d, '.nativ')), false, `no .nativ in ${d}`);
}
p.cleanup();
console.log('state callers g ok');
