// Per-task judge: setting, stub judge, not measured on error, grouping, uncalibrated line.
import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { judgeEachTask, loadJudgements } from '../src/core/evals/judge.js';
import { judgeGroups, judgeGroupsText } from '../src/core/scorecard/judge-groups.js';
import { agreementLine, judgeAgreement } from '../src/commands/scorecard-render.js';
import { parseSettings, SETTINGS_DEFAULTS } from '../src/core/settings/schema.js';
import { checkMilestone } from '../src/runner/milestone-check.js';

assert.equal(SETTINGS_DEFAULTS.evals.judgeEachTask, false);
assert.equal(parseSettings({}).evals.judgeEachTask, false);
assert.equal(parseSettings({ evals: { judgeEachTask: true } }).evals.judgeEachTask, true);
assert.throws(() => parseSettings({ evals: { judgeEachTask: 'yes' } }), /evals.judgeEachTask/);

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-judge-ms-'));
fs.mkdirSync(path.join(root, '.ai'));
const claude = { provider: 'claude-cli', model: 'claude-sonnet-5-5' };
const gemini = { provider: 'gemini-api', model: 'gemini-pro' };
const seen = [];
const good = {
  resolve: (r) => (r === 'documenter' ? gemini : claude),
  complete: async (_role, _root, req) => {
    seen.push(req.prompt);
    return { ...gemini, text: '{"score":4,"note":"ok"}' };
  },
};
const mk = (id, role) => ({ id, title: id, assignedSubagent: role, diff: `diff of ${id}` });

// Off: the milestone check never calls a judge and writes nothing.
const base = {
  root, cwd: root, milestoneId: 'm1', tasksSummary: '', baseRef: 'main', branch: 'b', fixRounds: 0,
};
let calls = 0;
const passDeps = (judge) => ({
  verify: async () => ({ failed: 0, tasks: [] }),
  role: async () => ({ status: 'done', text: 'VERDICT {"verdict":"pass","summary":"ok","findings":[]}' }),
  architect: async () => '{}', addTask: async () => null, digest: () => {}, judge,
});
const off = await checkMilestone(base, { ...passDeps(undefined) });
assert.equal(off.status, 'pass');
assert.equal(fs.existsSync(path.join(root, '.ai', 'judgements.json')), false);

// A judge that throws never fails the check.
const thrown = await checkMilestone(base, passDeps(async () => { calls++; throw new Error('boom'); }));
assert.equal(thrown.status, 'pass');
assert.equal(calls, 1);

// On with a stub judge: the diff is in the prompt and the doer is stored.
const all = await judgeEachTask(root, [mk('t1', 'backend'), mk('t2', 'worker')], good);
assert.ok(seen[0].includes('diff of t1'));
assert.equal(all.length, 2);
assert.equal(all[0].status, 'judged');
assert.deepEqual(all[0].doer, { role: 'backend', model: claude.model });

// A provider error marks the task not measured and does not throw.
const bad = { ...good, complete: async () => { throw Object.assign(new Error('x'), { code: 'RATE_LIMITED' }); } };
const after = await judgeEachTask(root, [mk('t3', 'worker')], bad);
assert.equal(after.find((j) => j.taskId === 't3').status, 'not_measured');
assert.equal(loadJudgements(root).length, 3);

// Grouping by role and model leaves not measured tasks out.
const groups = judgeGroups([
  { status: 'judged', score: 4, doer: { role: 'worker', model: 'a' } },
  { status: 'judged', score: 2, doer: { role: 'worker', model: 'b' } },
  { status: 'judged', score: 5, doer: { role: 'verifier', model: 'a' } },
  { status: 'not_measured', doer: { role: 'worker', model: 'a' } },
]);
assert.deepEqual(groups.byRole.find((g) => g.name === 'worker'), { name: 'worker', tasks: 2, mean: 3 });
assert.deepEqual(groups.byModel.find((g) => g.name === 'a'), { name: 'a', tasks: 2, mean: 4.5 });
assert.match(judgeGroupsText(groups), /role worker: 3.00 \(2 tasks\)/);
assert.equal(judgeGroupsText(judgeGroups([])), '');

// Under 10 ratings the judge says uncalibrated.
const ratings = [{ taskId: 't1', score: 4, at: 'x' }];
assert.match(agreementLine(judgeAgreement(ratings, loadJudgements(root))), /judge uncalibrated \(1 of 10/);
console.log('judge milestone ok');
