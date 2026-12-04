// The queue check, fix and review calls use the model of their role, never an invented one.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { checkMilestone } from '../dist/runner/milestone-check.js';
import { runReviews } from '../dist/core/review/review-run.js';

const read = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
for (const f of ['commands/queue.ts', 'runner/milestone-check.ts', 'core/review/review-run.ts']) {
  assert.ok(!/'sonnet'/.test(read(f)), `${f} still names sonnet`);
}

function project(config) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-role-callers-'));
  fs.mkdirSync(path.join(root, '.nativ'));
  fs.mkdirSync(path.join(root, '.ai'));
  fs.writeFileSync(path.join(root, '.nativ', 'config.json'), JSON.stringify(config));
  fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify({
    version: '1.0.0', projectName: 'd', lastUpdated: 'x', overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [] }],
  }));
  const learn = (id, proposer) => ({
    id, status: 'proposed', insight: `Fact ${id}`, createdAt: '2026-01-01', proposer,
  });
  fs.writeFileSync(path.join(root, '.ai', 'learnings.json'), JSON.stringify({
    version: '1.0.0', learnings: [learn('learn-a', { role: 'architect' }), learn('learn-v', { role: 'verifier' })],
  }));
  return root;
}

const role = (model) => ({ provider: 'claude-cli', model, effort: null });

async function checkModels(root, checkModel) {
  const seen = [];
  const deps = {
    verify: async () => ({ failed: 0, tasks: [] }),
    role: async (input) => {
      seen.push(input.model);
      return { status: 'done', text: 'VERDICT {"verdict":"pass","summary":"ok","findings":[]}' };
    },
  };
  await checkMilestone({
    root, cwd: root, milestoneId: 'm1', tasksSummary: '', baseRef: 'a', branch: 'b', fixRounds: 0, checkModel,
  }, deps);
  return seen;
}

async function reviewModels(root) {
  const seen = {};
  const complete = async (r, _root, req) => {
    seen[r] = req.model;
    return { provider: 'fake', model: 'x', text: JSON.stringify({ verdict: 'approve', reason: 'r', note: 'n' }) };
  };
  await runReviews(root, { deps: { complete } });
  return seen;
}

assert.deepEqual(await checkModels('.', 'opus-v'), ['opus-v']);
assert.deepEqual(await checkModels('.', undefined), [undefined]);

// Reviews use the model of the role that reviews; a legacy review.models value is ignored.
const withModels = project({
  roles: { architect: role('arch-m'), verifier: role('ver-m') },
  review: { models: { lesson: 'legacy' } },
});
assert.deepEqual(await reviewModels(withModels), { architect: 'arch-m', verifier: 'ver-m' });

const noModels = project({
  roles: { architect: role(null), verifier: role('ver-m') },
  review: { models: { lesson: 'legacy' } },
});
assert.deepEqual(await reviewModels(noModels), { architect: undefined, verifier: 'ver-m' });

// defaultQueueDeps has no injection point for its checks, so its wiring is asserted on source.
const queue = read('commands/queue.ts');
assert.match(queue, /checkModel: resolveRole\(root, 'verifier'\)\.model \?\? undefined/);
assert.match(queue, /architectModel = resolveRole\(root, 'architect'\)\.model \?\? undefined/);
assert.match(queue, /fixModel: architectModel/);
assert.match(queue, /defaultCheckDeps\(root, architectModel\)/);
console.log('role model callers ok');
