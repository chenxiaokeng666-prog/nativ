import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';

console.log('--- Starting Golden Fixture Verification ---');

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = (p) => pathToFileURL(path.join(repoRoot, 'dist', p)).href;
const { loadFixture, loadFixtures } = await import(dist('golden/fixtures.js'));

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-golden-')));

const base = () => ({
  id: 'demo', title: 'Demo', role: 'backend', kind: 'task', trials: 3,
  task: {
    title: 't', description: 'd', assignedSubagent: 'backend', targetFiles: ['a.js'],
    complexity: 'standard', verificationCommand: 'node a.js', acceptanceCriteria: ['works'],
  },
  hidden: ['node hidden/check.mjs'],
});

function build(id, mutate, skip) {
  const dir = path.join(tmp, id);
  fs.mkdirSync(dir, { recursive: true });
  const json = base();
  json.id = id;
  if (mutate) mutate(json);
  if (skip !== 'fixture.json') fs.writeFileSync(path.join(dir, 'fixture.json'), JSON.stringify(json));
  for (const part of ['repo', 'hidden', 'solution']) {
    if (part !== skip) fs.mkdirSync(path.join(dir, part), { recursive: true });
  }
  return dir;
}

function refused(dir, pattern) {
  assert.throws(() => loadFixture(dir), (e) => {
    assert.match(e.message, pattern);
    assert.equal(e.message.split('\n').length, 1);
    return true;
  });
}

try {
  const ok = loadFixture(build('demo'));
  assert.equal(ok.id, 'demo');
  assert.equal(ok.kind, 'task');
  assert.equal(ok.repoDir, path.join(tmp, 'demo', 'repo'));
  assert.equal(ok.task.targetFiles[0], 'a.js');

  const research = loadFixture(build('research-question', (j) => {
    j.kind = 'research'; j.role = 'researcher';
  }));
  assert.equal(research.kind, 'research');

  for (const part of ['fixture.json', 'repo', 'hidden', 'solution']) {
    refused(build(`no-${part.replace('.', '-')}`, null, part), new RegExp(`${part}`));
  }
  refused(path.join(tmp, 'nothing'), /does not exist/);
  refused(build('bad-kind', (j) => { j.kind = 'chat'; }), /kind/);
  refused(build('bad-role', (j) => { j.role = 'cook'; }), /role/);
  refused(build('bad-trials', (j) => { j.trials = 0; }), /trials/);
  refused(build('bad-hidden', (j) => { j.hidden = []; }), /hidden/);
  refused(build('bad-task', (j) => { delete j.task.verificationCommand; }), /verificationCommand/);
  refused(build('bad-files', (j) => { j.task.targetFiles = []; }), /targetFiles/);
  refused(build('bad-cx', (j) => { j.task.complexity = 'huge'; }), /complexity/);
  refused(build('bad-id', (j) => { j.id = 'other'; }, undefined), /folder name/);

  const list = loadFixtures(path.join(tmp, 'empty-golden'));
  assert.deepEqual(list, []);
  console.log('PASS: golden fixtures');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
