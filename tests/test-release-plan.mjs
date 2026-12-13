import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { planRelease, computeBump } = await import(
  pathToFileURL(path.join(repoRoot, 'dist', 'modules', 'release', 'index.js')).href
);

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

function makeRepo(tasks) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-relplan-')));
  git(root, 'init', '-q');
  git(root, 'config', 'user.email', 't@t.t');
  git(root, 'config', 'user.name', 't');
  fs.mkdirSync(path.join(root, '.ai'));
  const task = (id, kind) => ({
    id, title: `Title ${id.replace("task-", "n")}`, description: 'd', assignedSubagent: 'backend', dependencies: [],
    targetFiles: [], status: 'completed', verificationCommand: 'true',
    ...(kind ? { changeKind: kind } : {}),
  });
  const plan = {
    version: '1', projectName: 'p', lastUpdated: 'x', overallStatus: 'in_progress',
    activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'm', status: 'in_progress', tasks: tasks.map(([i, k]) => task(i, k)) }],
  };
  fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify(plan));
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'one');
  return root;
}

test('bump rules, with breaking as minor before 1.0.0', () => {
  assert.equal(computeBump(['fix', 'breaking'], '1.2.3'), 'major');
  assert.equal(computeBump(['fix', 'breaking'], '0.2.3'), 'minor');
  assert.equal(computeBump(['fix', 'feature'], '1.0.0'), 'minor');
  assert.equal(computeBump(['fix', 'internal'], '1.0.0'), 'patch');
  assert.equal(computeBump(['internal'], '1.0.0'), 'none');
});

test('no tag: all completed tasks, grouped changelog without ids', () => {
  const root = makeRepo([['task-1', 'feature'], ['task-2', 'fix'], ['task-3', 'internal']]);
  const res = planRelease(root);
  assert.equal(res.ok, true);
  assert.equal(res.lastTag, null);
  assert.equal(res.next, '0.1.0');
  assert.deepEqual(res.changelog.features, ['Title n1']);
  assert.deepEqual(res.changelog.fixes, ['Title n2']);
  assert.ok(!res.markdown.includes('task-3') && !res.markdown.includes('Title n3'));
  assert.ok(!/task-\d/.test(res.markdown));
  assert.match(res.markdown, /### Features/);
});

test('tag: version builds on it', () => {
  const root = makeRepo([['task-1', 'fix']]);
  git(root, 'tag', 'v1.4.2');
  setCompleted(root, ['task-1'], '2999-01-01T00:00:00Z');
  const res = planRelease(root);
  assert.equal(res.lastTag, 'v1.4.2');
  assert.equal(res.next, '1.4.3');
});

test('only internal tasks give no version', () => {
  const res = planRelease(makeRepo([['task-1', 'internal']]));
  assert.equal(res.ok, true);
  assert.equal(res.bump, 'none');
  assert.equal(res.next, null);
});

test('unknown kinds refuse and print no version', () => {
  const res = planRelease(makeRepo([['task-1', 'feature'], ['task-2', undefined]]));
  assert.equal(res.ok, false);
  assert.match(res.error, /classify/);
  assert.deepEqual(res.unknown.map((t) => t.id), ['task-2']);
  assert.equal(res.next, undefined);
});

test('outside a git repo reports an error', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-relplan-nogit-')));
  const res = planRelease(dir);
  assert.equal(res.ok, false);
  assert.ok(res.error.length > 0);
});

function setBreakingCheck(root, command) {
  fs.mkdirSync(path.join(root, '.nativ'), { recursive: true });
  const config = { release: { breakingCheck: command } };
  fs.writeFileSync(path.join(root, '.nativ', 'config.json'), JSON.stringify(config));
}

const failing = 'node -e "process.exit(1)"';
const passing = 'node -e "process.exit(0)"';

test('failing breaking check with no breaking task refuses', () => {
  const root = makeRepo([['task-1', 'feature']]);
  setBreakingCheck(root, failing);
  const res = planRelease(root);
  assert.equal(res.ok, false);
  assert.match(res.error, /release\.breakingCheck/);
  assert.equal(res.next, undefined);
});

test('passing breaking check does not refuse', () => {
  const root = makeRepo([['task-1', 'feature']]);
  setBreakingCheck(root, passing);
  assert.equal(planRelease(root).ok, true);
});

test('failing breaking check is fine when a task is marked breaking', () => {
  const root = makeRepo([['task-1', 'breaking']]);
  setBreakingCheck(root, failing);
  assert.equal(planRelease(root).ok, true);
});

function setCompleted(root, ids, at) {
  const file = path.join(root, '.ai', 'master_plan.json');
  const plan = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const t of plan.milestones[0].tasks) if (ids.includes(t.id)) t.completedAt = at;
  fs.writeFileSync(file, JSON.stringify(plan));
}

function tagAt(root, iso) {
  const env = { ...process.env, GIT_COMMITTER_DATE: iso };
  execFileSync('git', ['tag', '-a', 'v1.0.0', '-m', 'r'], { cwd: root, env });
}

const past = '2020-01-01T00:00:00Z';
const mid = '2021-01-01T00:00:00Z';
const future = '2022-01-01T00:00:00Z';

test('task completed before the tag is not counted', () => {
  const root = makeRepo([['task-1', 'feature']]);
  setCompleted(root, ['task-1'], past);
  tagAt(root, mid);
  const res = planRelease(root);
  assert.equal(res.ok, true);
  assert.equal(res.taskCount, 0);
  assert.equal(res.bump, 'none');
});

test('task completed after a tag on its base commit is counted', () => {
  const root = makeRepo([['task-1', 'feature']]);
  tagAt(root, mid);
  setCompleted(root, ['task-1'], future);
  const res = planRelease(root);
  assert.equal(res.taskCount, 1);
  assert.deepEqual(res.changelog.features, ['Title n1']);
});

test('archive older than the tag is not counted', () => {
  const root = makeRepo([['task-1', 'feature']]);
  setCompleted(root, ['task-1'], past);
  tagAt(root, mid);
  fs.writeFileSync(path.join(root, 'f.txt'), 'x');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'later');
  const file = path.join(root, '.ai', 'master_plan.json');
  const plan = JSON.parse(fs.readFileSync(file, 'utf8'));
  const archive = path.join(root, '.ai', 'archive');
  fs.mkdirSync(archive, { recursive: true });
  fs.writeFileSync(path.join(archive, 'm1.json'), JSON.stringify({ tasks: plan.milestones[0].tasks }));
  plan.milestones[0].archived = { commit: null, archivedAt: past };
  plan.milestones[0].tasks = [];
  fs.writeFileSync(file, JSON.stringify(plan));
  assert.equal(planRelease(root).taskCount, 0);
});

test('live task with no completedAt anywhere in its milestone is old', () => {
  const root = makeRepo([['task-1', 'feature']]);
  tagAt(root, mid);
  assert.equal(planRelease(root).taskCount, 0);
});

test('live task with no completedAt counts when a sibling has one', () => {
  const root = makeRepo([['task-1', 'feature'], ['task-2', 'fix']]);
  setCompleted(root, ['task-2'], future);
  tagAt(root, mid);
  const res = planRelease(root);
  assert.equal(res.taskCount, 2);
});

function addArchive(root, id, archivedAt, tasks) {
  const file = path.join(root, '.ai', 'master_plan.json');
  const plan = JSON.parse(fs.readFileSync(file, 'utf8'));
  const dir = path.join(root, '.ai', 'archive');
  fs.mkdirSync(dir, { recursive: true });
  if (tasks) fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify({ tasks }));
  plan.milestones.push({
    id, name: id, status: 'completed', tasks: [], archived: { archivedAt, commit: 'deadbeef' },
  });
  fs.writeFileSync(file, JSON.stringify(plan));
}

const archived = (id) => ({
  id, title: 'Title ' + id, description: 'd', assignedSubagent: 'backend', dependencies: [],
  targetFiles: [], status: 'completed', verificationCommand: 'true', changeKind: 'fix',
});

test('archives count by archivedAt; older ones are not read', () => {
  const root = makeRepo([['task-1', 'feature']]);
  setCompleted(root, ['task-1'], past);
  addArchive(root, 'm-old', past); // no archive file: reading it would fail
  addArchive(root, 'm-new', future, [archived('task-a'), archived('task-b')]);
  tagAt(root, mid);
  const res = planRelease(root);
  assert.equal(res.ok, true);
  assert.equal(res.taskCount, 2);
});

function gitCallsFor(taskTotal) {
  const ids = Array.from({ length: taskTotal }, (_, i) => ['task-' + (i + 1), 'fix']);
  const root = makeRepo(ids);
  setCompleted(root, ids.map(([id]) => id), future);
  tagAt(root, mid);
  const trace = path.join(root, 'trace.log');
  process.env.GIT_TRACE = trace;
  try {
    planRelease(root);
  } finally {
    delete process.env.GIT_TRACE;
  }
  const text = fs.existsSync(trace) ? fs.readFileSync(trace, 'utf8') : '';
  return text.split('\n').filter((l) => /trace: (built-in|exec|run_command): /.test(l)).length;
}

test('git process count does not grow with the number of tasks', () => {
  const few = gitCallsFor(2);
  const many = gitCallsFor(20);
  assert.ok(few > 0);
  assert.equal(many, few);
});
