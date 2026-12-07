import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {
  verifyTasks, renderVerifyJson, proposeLesson, addFinding, readScorecard, renderScorecardJson,
  reviewProposals, readDigest, archiveMilestone, renderArchive, renderRefused,
} from '../src/app/index.ts';

console.log('--- verify, learn, finding, scorecard, review and archive use cases ---');
delete process.env.NATIV_AGENT_ID;

const task = (id, extra = {}) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [],
  targetFiles: [], status: 'pending', verificationCommand: '', notes: '', ...extra,
});
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-app-plan-tools-'));
fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
const plan = {
  version: '1.0.0', projectName: 'app', lastUpdated: 'x', overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [
    task('t1', { verificationCommand: 'node -e "process.exit(0)"' }),
    task('t2', { verificationCommand: 'node -e "process.exit(1)"' }),
  ] }],
};
fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan));

const pass = await verifyTasks({ root: dir, taskId: 't1' });
assert.equal(renderVerifyJson(pass, dir).failed, false);
const fail = await verifyTasks({ root: dir, taskId: 't2' });
const rendered = renderVerifyJson(fail, dir);
assert.equal(rendered.failed, true);
assert.equal(JSON.parse(rendered.lines[0].text).failed, 1);

const lesson = proposeLesson({ dir, insight: 'a lesson', files: ['a'] });
assert.equal(lesson.ok && lesson.learning.insight, 'a lesson');
const badLesson = proposeLesson({ dir, insight: '  ' });
assert.equal(badLesson.ok, false);
assert.equal(renderRefused(badLesson).lines[0].text, '✖ A learning needs a one-line insight.');

assert.equal(addFinding({ dir, taskId: 't1', kind: 'zz', severity: 'low' }).code, 'bad_kind');
assert.equal(addFinding({ dir, taskId: 't1', kind: 'defect', severity: 'zz' }).code, 'bad_severity');
assert.equal(addFinding({ dir, taskId: 'nope', kind: 'defect', severity: 'low' }).code, 'not_found');
const found = addFinding({ dir, taskId: 't1', kind: 'defect', severity: 'low' });
assert.match(found.id, /^f-[0-9a-f]{6}$/);

assert.equal(renderScorecardJson(readScorecard(dir, { by: 'x' })).failed, true);
assert.equal(renderScorecardJson(readScorecard(dir)).failed, false);

const seen = [];
const runner = async (root, options) => { seen.push(options); return ['outcome']; };
const log = () => {};
assert.equal((await reviewProposals({ root: dir, kind: 'zz', log }, runner)).code, 'bad_kind');
assert.equal((await reviewProposals({ root: dir, max: 0, log }, runner)).code, 'bad_max');
const reviewed = await reviewProposals({ root: dir, ids: [], max: '2', log }, runner);
assert.deepEqual(reviewed.outcomes, ['outcome']);
assert.equal(seen[0].ids, undefined);
assert.equal(seen[0].max, 2);

assert.equal(readDigest(dir, { kind: 'zz' }).code, 'bad_kind');
assert.equal(readDigest(dir, {}).ok, true);

const refusedArchive = await archiveMilestone({ root: dir, ids: ['nope'], summary: 's' });
assert.equal(renderArchive(refusedArchive).failed, true);
const both = await archiveMilestone({ root: dir, ids: ['m1'], summary: 's', summariesFile: 'x.json' });
assert.equal(both.reason, 'Use --summary or --summaries, not both.');

console.log('ok');
