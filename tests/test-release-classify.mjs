import './helpers/test-home.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = (rel) => import(pathToFileURL(path.join(repoRoot, 'dist', rel)).href);
const { classifyTasks: classify } = await load('core/release-classify.js');
const { updateArchivedTasks } = await load('modules/gate/index.js');
const { registerUndoer } = await load('modules/governance/index.js');
registerUndoer('archive', updateArchivedTasks);
const classifyTasks = (root, ids, kind) => classify(root, ids, kind, updateArchivedTasks);
const { statePath, resolveState } = await load('modules/state/index.js');
const { planStore } = await load('modules/plan/index.js');
const { listDigest } = await load('modules/governance/index.js');

const task = (id, status, kind) => ({
  id, title: id, description: 'd', assignedSubagent: 'backend', dependencies: [],
  targetFiles: [], status, verificationCommand: 'true', ...(kind ? { changeKind: kind } : {}),
});

function makeProject() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-classify-')));
  fs.mkdirSync(path.dirname(planStore.planStorePath(root)), { recursive: true });
  const plan = {
    version: '1', projectName: 'p', lastUpdated: 'x', overallStatus: 'in_progress',
    activeMilestoneId: 'm2',
    milestones: [
      { id: 'm1', name: 'old', status: 'completed', tasks: [],
        archived: { archivedAt: new Date().toISOString(), taskIds: ['a-1', 'a-2'], summary: 's' } },
      { id: 'm2', name: 'live', status: 'in_progress',
        tasks: [task('l-1', 'completed', 'fix'), task('l-2', 'completed'), task('l-3', 'pending')] },
    ],
  };
  fs.writeFileSync(planStore.planStorePath(root), JSON.stringify(plan));
  const dir = statePath(resolveState(root), 'archiveDir');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'm1.json'),
    JSON.stringify({ id: 'm1', tasks: [task('a-1', 'completed', 'feature'), task('a-2', 'completed')] }));
  return { root, dir };
}

const readPlan = (root) => JSON.parse(fs.readFileSync(planStore.planStorePath(root), 'utf8'));
const readArchive = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'm1.json'), 'utf8'));

test('sets live and archived tasks in one call with one digest entry', async () => {
  const { root, dir } = makeProject();
  const res = await classifyTasks(root, ['l-1', 'l-2', 'a-1', 'a-2'], 'breaking');
  assert.equal(res.ok, true);
  const live = readPlan(root).milestones[1].tasks;
  assert.deepEqual(live.map((t) => t.changeKind), ['breaking', 'breaking', undefined]);
  assert.deepEqual(readArchive(dir).tasks.map((t) => t.changeKind), ['breaking', 'breaking']);
  const list = listDigest(root).value.entries;
  assert.equal(list.length, 1);
  const prev = list[0].undo.before.changes.map((c) => c.previous);
  assert.deepEqual(prev, ['fix', null, 'feature', null]);
});

test('unknown or non-completed id refuses and changes nothing', async () => {
  const { root, dir } = makeProject();
  const bad = await classifyTasks(root, ['l-1', 'nope'], 'feature');
  assert.equal(bad.ok, false);
  assert.match(bad.error, /nope/);
  const pending = await classifyTasks(root, ['a-1', 'l-3'], 'feature');
  assert.equal(pending.ok, false);
  assert.match(pending.error, /l-3/);
  assert.equal(readPlan(root).milestones[1].tasks[0].changeKind, 'fix');
  assert.equal(readArchive(dir).tasks[0].changeKind, 'feature');
});

test('undo restores every previous kind, live and archived', async () => {
  const { root, dir } = makeProject();
  await classifyTasks(root, ['l-1', 'l-2', 'a-1', 'a-2'], 'breaking');
  const { undoDigestEntry } = await load('modules/governance/index.js');
  const id = listDigest(root).value.entries[0].id;
  const res = undoDigestEntry(root, id);
  assert.equal(res.ok, true, res.error);
  assert.deepEqual(readPlan(root).milestones[1].tasks.map((t) => t.changeKind), ['fix', undefined, undefined]);
  assert.deepEqual(readArchive(dir).tasks.map((t) => t.changeKind), ['feature', undefined]);
});
