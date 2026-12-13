// nativ eval judge: sampled tasks only, rate 1 judges all, same family not measured.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runEvalJudge } from '../src/commands/eval.js';
import { loadJudgements } from '../src/core/evals/judge.js';
import { ALL_RECORDS } from '../src/commands/registry/index.js';

const claude = { provider: 'claude-cli', model: 'claude-sonnet-5-5' };
const gemini = { provider: 'gemini-api', model: 'gemini-pro' };
const reply = (c) => ({ ...c, text: '{"score":4,"note":"ok"}' });
const diff = { resolve: (r) => (r === 'worker' ? claude : gemini), complete: async () => reply(gemini) };
const same = { resolve: () => claude, complete: async () => reply(claude) };

function project(role) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-evalwire-'));
  fs.mkdirSync(path.join(root, '.ai'));
  const tasks = Array.from({ length: 10 }, (_, i) => ({
    id: `task-${i + 1}`, title: 'T', description: 'd', targetFiles: ['a.ts'],
    status: 'completed', dependencies: [], assignedSubagent: role,
  }));
  const plan = { milestones: [{ id: 'm1', name: 'M', status: 'active', tasks }] };
  fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify(plan));
  return root;
}

const log = console.log;
console.log = () => {};
const a = project();
await runEvalJudge(a, { rate: '1' }, diff);
const b = project();
await runEvalJudge(b, { rate: '0.5' }, diff);
const c = project();
await runEvalJudge(c, { rate: '1' }, same);
const seen = [];
const spy = { resolve: (r) => (seen.push(r), claude), complete: async () => reply(claude) };
await runEvalJudge(project('qa-tester'), { rate: '1' }, spy);
console.log = log;
assert.notEqual(seen[0], 'worker', 'doer resolved from the task role');

const all = loadJudgements(a);
assert.equal(all.length, 10);
assert.ok(all.every((j) => j.status === 'judged'));
const half = loadJudgements(b);
assert.ok(half.length > 0 && half.length < 10, 'sampled tasks only');
assert.ok(loadJudgements(c).every((j) => j.status === 'not_measured'));
assert.ok(ALL_RECORDS.some((r) => r.id === 'eval.judge'));
console.log('eval wiring ok');
