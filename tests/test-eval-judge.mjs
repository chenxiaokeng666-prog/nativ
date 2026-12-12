// Eval judge: different-model pick, not measured, sampling, results file, usage-limit stop.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  judgeTask, runJudge, inSample, loadJudgements, judgementsPath, pickJudgeRole,
} from '../src/core/evals/judge.js';
import { parseTaskJudgement } from '../src/core/review/rubric.js';
import { ProviderError } from '../src/providers/types.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-judge-'));
fs.mkdirSync(path.join(root, '.ai'));
const claude = { provider: 'claude-cli', model: 'claude-sonnet-5-5' };
const gemini = { provider: 'gemini-api', model: 'gemini-pro' };
const task = { id: 'task-1', title: 'T', description: 'd', targetFiles: ['a.ts'] };
const reply = (c) => ({ provider: c.provider, model: c.model, text: '{"score":4,"note":"fine"}' });

const same = { resolve: () => claude, complete: async () => reply(claude) };
const calls = [];
const diff = {
  resolve: (r) => (r === 'worker' ? claude : gemini),
  complete: async (role, _r, req) => { calls.push(role); assert.ok(req.system); return reply(gemini); },
};

assert.equal(pickJudgeRole(claude, same.resolve), null);
assert.equal((await judgeTask(root, task, same)).status, 'not_measured');
assert.equal(calls.length, 0);

const judged = await judgeTask(root, task, diff);
assert.equal(judged.status, 'judged');
assert.equal(judged.score, 4);
assert.equal(judged.judge.provider, 'gemini-api');

// A chain fallback to the doer's model is never a judgement.
const fallback = { ...diff, complete: async () => reply(claude) };
assert.equal((await judgeTask(root, task, fallback)).status, 'not_measured');

assert.equal(parseTaskJudgement('{"score":9,"note":"x"}'), null);
assert.equal(parseTaskJudgement('{"score":3,"note":"x","extra":1}'), null);
assert.equal(parseTaskJudgement('nope'), null);

assert.equal(inSample('a', 1), true);
assert.equal(inSample('a', 0), false);
assert.equal(inSample('task-7') , inSample('task-7'));

const tasks = Array.from({ length: 10 }, (_, i) => ({ ...task, id: `t${i}` }));
const out = await runJudge(root, tasks, diff, 1);
assert.equal(out.length, 10);
assert.equal(loadJudgements(root).length, 10);
assert.ok(fs.existsSync(judgementsPath(root)));
const again = await runJudge(root, tasks, diff, 1);
assert.equal(again.length, 10);

const limited = { ...diff, complete: async () => { throw new ProviderError('RATE_LIMITED', 'limit'); } };
const fresh = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-judge-'));
assert.deepEqual(await runJudge(fresh, tasks, limited, 1), []);

fs.rmSync(root, { recursive: true, force: true });
fs.rmSync(fresh, { recursive: true, force: true });
console.log('eval judge ok');
