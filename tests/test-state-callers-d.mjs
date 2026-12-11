// Queue, runs, scorecard and style commands read and write external state from every root.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeExternalProject, git } from './helpers/external-project.mjs';

const p = makeExternalProject();
process.env.NATIV_HOME = p.home;
process.env.NATIV_AGENT_ID = 'worker-d';
delete process.env.NATIV_RUN_ID;
const state = await import('../src/modules/state/index.ts');
const queue = await import('../src/commands/queue.ts');
const runs = await import('../src/commands/runs.ts');
const scorecard = await import('../src/commands/scorecard.ts');
const style = await import('../src/commands/style.ts');
const store = await import('../src/core/style/style-store.ts');
const orch = await import('../src/runner/orchestrator.ts');

const st = state.resolveState(p.repo);
const planFile = state.statePath(st, 'plan');
fs.mkdirSync(path.dirname(planFile), { recursive: true });
fs.writeFileSync(planFile, JSON.stringify({ projectName: 'x', milestones: [] }));
const tdir = state.statePath(st, 'transcriptsDir');
fs.mkdirSync(tdir, { recursive: true });
fs.writeFileSync(path.join(tdir, 'run-aaaa1111.jsonl'),
  JSON.stringify({ type: 'start', runId: 'run-aaaa1111', taskId: 't1' }) + '\n');
const bad = "export const q = (db: any) => db.query('SELECT * FROM t').catch(() => []);\n";
fs.writeFileSync(path.join(p.repo, 'a.ts'), bad);
fs.writeFileSync(path.join(p.repo, 'b.ts'), bad);
git(p.repo, 'add', 'a.ts', 'b.ts');
git(p.repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'add source');

fs.mkdirSync(path.join(p.repo, 'sub'));
const wt = path.join(p.tmp, 'wt');
git(p.repo, 'worktree', 'add', '-q', wt, '-b', 'w');
const dirs = [p.repo, path.join(p.repo, 'sub'), wt];

const out = [];
const origLog = console.log;
console.log = (...a) => out.push(a.join(' '));
process.exitCode = 0;
try {
  for (const dir of dirs) {
    out.length = 0;
    const cfg = queue.loadQueueConfig(dir);
    assert.ok(cfg, `queue config from ${dir}`);
    await style.runStyleScan(dir, {});
    await style.runStyleShow(dir, { json: true });
    scorecard.runScorecard(dir, {});
    runs.runRunsList(dir, { json: true });
    assert.ok(out.join('\n').includes('run-aaaa1111') || out.join('\n').includes('aaaa1111'),
      `runs list sees transcript from ${dir}`);
  }
  assert.equal(process.exitCode ?? 0, 0, 'no command failed');
  // Queue write path: acquire, record a stop request, read back.
  const got = orch.acquireOrchestrator(wt, 'cli', { concurrency: 1, baseBranch: 'main' });
  assert.ok(got, 'queue acquired');
  orch.requestStop(path.join(p.repo, 'sub'), {});
  assert.equal(orch.readQueueState(p.repo).stopRequested, true);
  assert.ok(fs.existsSync(state.statePath(st, 'queue')), 'queue record in external state');
  orch.releaseOrchestrator(p.repo);
  // Style decide: the underlying function, from each root.
  const file = store.loadCodeStyle(p.repo).file;
  const rule = file.decisions.find((d) => d.status === 'pending')?.rule;
  assert.ok(rule, 'scan produced a decision');
  origLog(`decision rule: ${rule}`);
  for (const dir of dirs) {
    const res = store.decideStyleRule(dir, rule, 'nativ', 'tester');
    assert.equal(res.decisions.find((d) => d.rule === rule).status, 'nativ');
  }
} finally {
  console.log = origLog;
}
for (const d of [p.repo, wt]) {
  assert.equal(fs.existsSync(path.join(d, '.ai')), false, `no .ai in ${d}`);
  assert.equal(fs.existsSync(path.join(d, '.nativ')), false, `no .nativ in ${d}`);
}
p.cleanup();
console.log('state callers d ok');
