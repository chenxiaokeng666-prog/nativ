import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseSourceRef, resolveSourceRef } from '../dist/core/source-ref.js';
import { askQuestion, readAnswers, answerQuestion } from '../dist/core/questions.js';
import { runTaskAnswer } from '../dist/commands/task/task-ask.js';
import { resolveState, statePath } from '../dist/modules/state/index.js';
import { mintGrant } from '../dist/core/grants.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'answer-source-'));
fs.mkdirSync(path.join(root, '.ai'));
fs.writeFileSync(path.join(root, '.ai', 'api_contracts.json'), '{}');
fs.writeFileSync(path.join(root, 'notes.md'), 'x');
fs.writeFileSync(path.join(root, '.env'), 'A=1');
fs.writeFileSync(path.join(root, '.ai', 'learnings.json'), JSON.stringify({
  version: '1.0.0', updatedAt: '', learnings: [{ id: 'l-1', status: 'approved', insight: 'x' }],
}));
const task = {
  id: 't1', title: 't1', description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: [],
  status: 'in_progress', claimedBy: 'w1', claimedAt: new Date().toISOString(), verificationCommand: '',
};
fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify({
  version: '1.0.0', projectName: 'q', lastUpdated: '', overallStatus: 'in_progress',
  activeMilestoneId: 'm1', milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [task] }],
}));
const pending = () => JSON.parse(
  fs.readFileSync(path.join(root, '.ai', 'master_plan.json'), 'utf8'),
).milestones[0].tasks[0].pendingQuestion;

// grammar
assert.deepEqual(parseSourceRef('plan:notes.md'), { kind: 'plan', value: 'notes.md' });
for (const k of ['contract', 'lesson', 'answer', 'finding']) assert.equal(parseSourceRef(`${k}:x`).kind, k);
for (const bad of ['', 'url:http://x', 'plan', 'plan:', ':x', 'Plan:x', undefined]) {
  assert.equal(parseSourceRef(bad), null, String(bad));
}

// each kind resolves or refuses
assert.equal(resolveSourceRef(root, 'plan:notes.md').ok, true);
assert.equal(resolveSourceRef(root, 'plan:nope.md').ok, false);
assert.equal(resolveSourceRef(root, 'contract:api_contracts').ok, true);
assert.equal(resolveSourceRef(root, 'contract:db_schema').ok, false);
assert.equal(resolveSourceRef(root, 'lesson:l-1').ok, true);
assert.equal(resolveSourceRef(root, 'lesson:l-9').ok, false);
assert.equal(resolveSourceRef(root, 'answer:a-9').ok, false);
assert.equal(resolveSourceRef(root, 'finding:f-9').ok, false);
assert.equal(resolveSourceRef(root, 'bogus:1').ok, false);

// path escape refused
assert.equal(resolveSourceRef(root, 'plan:../outside.md').ok, false);
assert.equal(resolveSourceRef(root, `plan:${path.join(os.tmpdir(), 'x')}`).ok, false);
assert.equal(resolveSourceRef(root, 'plan:.env').ok, false);

// answer needs a source, a bad one keeps the question
await askQuestion(root, 't1', 'Which?', 'w1');
const key = () => 'k';
const grantDir = path.join(root, '.nativ', 'grants');
const grant = (args) => mintGrant({
  dir: grantDir, verb: 'task answer', args, keyProvider: key, caller: 'pm', sessionId: 's',
});
const run = (args, source) => runTaskAnswer('t1', 'ok', root, {
  keyProvider: key, args, source, requireSource: true,
});
grant('t1 ok');
const errors = [];
const origError = console.error;
console.error = (m) => errors.push(String(m));
assert.equal(await run('t1 ok', undefined), null);
assert.match(errors.join(''), /architect|card/i);
assert.ok(pending());
assert.equal(await run('t1 ok', 'plan:nope.md'), null);
assert.ok(pending());
console.error = origError;
assert.ok(await run('t1 ok', 'plan:notes.md'));
assert.equal(pending(), undefined);
assert.equal(readAnswers(root, 't1')[0].source, 'plan:notes.md');

// an answer id now resolves
const id = readAnswers(root, 't1')[0].id;
assert.equal(resolveSourceRef(root, `answer:${id}`).ok, true);

// a link inside the project that points outside is refused
const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'answer-outside-'));
fs.writeFileSync(path.join(outside, 'secret.md'), 'x');
try {
  fs.symlinkSync(outside, path.join(root, 'link'), 'junction');
  assert.equal(resolveSourceRef(root, 'plan:link/secret.md').ok, false);
} catch (e) {
  if (e.code !== 'EPERM') throw e;
  console.log('note: link case skipped (EPERM)');
}
fs.rmSync(outside, { recursive: true, force: true });

// a folder is refused, a plan source must be a file
fs.mkdirSync(path.join(root, 'adir'));
assert.equal(resolveSourceRef(root, 'plan:adir').ok, false);

// a damaged answers file refuses instead of throwing
const answersFile = statePath(resolveState(root), 'answers');
for (const bad of ['{not json', '{"a":1}']) {
  fs.writeFileSync(answersFile, bad);
  const r = resolveSourceRef(root, 'answer:a-1');
  assert.equal(r.ok, false, bad);
  assert.match(r.reason, /answer/i);
}

fs.rmSync(root, { recursive: true, force: true });
console.log('answer source ok');
