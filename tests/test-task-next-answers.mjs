// task next shows the past answers of the task: json key, empty list, other tasks, text output.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runTaskNext } from '../dist/commands/task/task-query.js';
import { resolveState, statePath } from '../dist/modules/state/index.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'next-answers-'));
fs.mkdirSync(path.join(root, '.ai'));
const task = (id) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: [],
  status: 'pending', verificationCommand: 'true',
});
const plan = {
  version: '1.0.0', projectName: 'q', lastUpdated: '', overallStatus: 'in_progress',
  activeMilestoneId: 'm1', milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [task('t1')] }],
};
fs.writeFileSync(statePath(resolveState(root), 'plan'), JSON.stringify(plan));

async function capture(json) {
  const lines = [];
  const original = console.log;
  console.log = (...args) => lines.push(args.join(' '));
  try {
    await runTaskNext(root, { json });
  } finally {
    console.log = original;
  }
  return lines.join('\n');
}

const answer = (id, taskId, text, at) => ({
  id, taskId, question: `Q ${text}`, answer: text, answeredAt: at, answeredBy: 'pm',
});

try {
  // empty answers
  const empty = JSON.parse(await capture(true));
  assert.deepEqual(empty.task.answers, []);

  const file = statePath(resolveState(root), 'answers');
  fs.writeFileSync(file, JSON.stringify([
    answer('a1', 't1', 'first', '2026-01-01T00:00:00Z'),
    answer('a2', 't9', 'elsewhere', '2026-01-02T00:00:00Z'),
    answer('a3', 't1', 'second', '2026-01-03T00:00:00Z'),
  ]));

  // task next lists answers, oldest first; other tasks excluded
  const withAnswers = JSON.parse(await capture(true));
  assert.deepEqual(withAnswers.task.answers.map((a) => a.answer), ['first', 'second']);
  assert.ok(!JSON.stringify(withAnswers.task.answers).includes('elsewhere'));

  // text output
  const text = await capture(false);
  assert.match(text, /Past answer/);
  assert.match(text, /Q first/);
  assert.match(text, /second/);
  assert.ok(!text.includes('elsewhere'));
  console.log('test-task-next-answers passed');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
