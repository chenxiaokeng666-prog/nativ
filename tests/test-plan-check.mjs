// Plan check rules: each rule passes a sound task and flags a broken one, in a temp project.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkTask } from '../src/core/plan-check.ts';

const created = [];
let passed = 0;

const task = (id, extra = {}) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: [],
  status: 'pending', verificationCommand: 'true', notes: '', ...extra,
});

const planOf = (...tasks) => ({
  version: '1', projectName: 'p', lastUpdated: '', overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'm1', status: 'in_progress', tasks }],
});

function write(root, rel, text) {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text);
}

function project() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-plan-check-'));
  created.push(root);
  write(root, '.ai/ui_specs.md', [
    '# Specs', '', '## Home', 'The home page.', '',
    '## Bento placement', '<!-- nativ:protected -->', '- Forbidden: full-width hero', '',
  ].join('\n'));
  write(root, 'tests/test-tracked.mjs', "import x from '../dist/index.js';\n");
  write(root, 'tests/test-plain.mjs', "import assert from 'node:assert';\n");
  spawnSync('git', ['init', '-q'], { cwd: root });
  spawnSync('git', ['add', '.'], { cwd: root });
  return root;
}

function rulesOf(plan, t, root) {
  const findings = checkTask(plan, t, root);
  for (const f of findings) assert.ok(f.message && f.taskId === t.id);
  return findings.map((f) => f.rule);
}

function test(name, fn) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

const root = project();

test('rule 1: own or tracked unclaimed tests pass, untracked or claimed ones fail', () => {
  const own = task('t1', { verificationCommand: 'node tests/test-new.mjs', targetFiles: ['tests/test-new.mjs'] });
  assert.deepEqual(rulesOf(planOf(own), own, root), []);
  const tracked = task('t1', { verificationCommand: 'node tests/test-plain.mjs' });
  assert.deepEqual(rulesOf(planOf(tracked), tracked, root), []);
  const untracked = task('t1', { verificationCommand: 'node tests/test-missing.mjs' });
  assert.deepEqual(rulesOf(planOf(untracked), untracked, root), ['verify-test-scope']);
  const other = task('t2', { retiresTests: ['tests/test-plain.mjs'] });
  assert.deepEqual(rulesOf(planOf(tracked, other), tracked, root), ['verify-test-scope']);
  const done = { ...other, status: 'completed' };
  assert.deepEqual(rulesOf(planOf(tracked, done), tracked, root), []);
});

test('rule 2: code under dist/ needs npm run build first', () => {
  const built = task('t1', { verificationCommand: 'npm run build && node tests/test-tracked.mjs' });
  assert.deepEqual(rulesOf(planOf(built), built, root), []);
  const bare = task('t1', { verificationCommand: 'node tests/test-tracked.mjs' });
  assert.deepEqual(rulesOf(planOf(bare), bare, root), ['build-before-dist']);
  const direct = task('t1', { verificationCommand: 'node dist/index.js --help' });
  assert.deepEqual(rulesOf(planOf(direct), direct, root), ['build-before-dist']);
});

test('rule 3: every specRefs anchor exists', () => {
  const good = task('t1', { specRefs: ['ui_specs.md#home'] });
  assert.deepEqual(rulesOf(planOf(good), good, root), []);
  const bad = task('t1', { specRefs: ['ui_specs.md#nowhere'] });
  assert.deepEqual(rulesOf(planOf(bad), bad, root), ['spec-anchor-missing']);
});

test('rule 4: a task may not ask for what a protected section forbids', () => {
  const fine = task('t1', { specRefs: ['ui_specs.md#bento-placement'], description: 'Place tiles.' });
  assert.deepEqual(rulesOf(planOf(fine), fine, root), []);
  const clash = task('t1', { specRefs: ['ui_specs.md#bento-placement'], description: 'Add a full-width hero.' });
  assert.deepEqual(rulesOf(planOf(clash), clash, root), ['protected-section-conflict']);
});

test('rule 5: each allow-list reason names a real anchor', () => {
  const good = task('t1', { notes: 'Allow: pure black, see ui_specs.md#home' });
  assert.deepEqual(rulesOf(planOf(good), good, root), []);
  const none = task('t1', { notes: 'Allow: pure black because it looks good' });
  assert.deepEqual(rulesOf(planOf(none), none, root), ['allow-reason-anchor']);
  const missing = task('t1', { notes: 'Allow: pure black, see ui_specs.md#gone' });
  assert.deepEqual(rulesOf(planOf(missing), missing, root), ['allow-reason-anchor']);
});

test('rule 5: only a line that starts with Allow: counts', () => {
  const mid = task('t1', { notes: 'The colour is allowed: pure black because it looks good' });
  assert.deepEqual(rulesOf(planOf(mid), mid, root), []);
  const bullet = task('t1', { notes: '- Allow: pure black because it looks good' });
  assert.deepEqual(rulesOf(planOf(bullet), bullet, root), ['allow-reason-anchor']);
});

test('rule 1: a test a dependency creates, directly or further back, passes', () => {
  const cmd = 'node tests/test-dep.mjs';
  const base = task('t1', { targetFiles: ['tests/test-dep.mjs'], status: 'completed' });
  const mid = task('t2', { dependencies: ['t1'], status: 'completed' });
  const direct = task('t3', { dependencies: ['t1'], verificationCommand: cmd });
  assert.deepEqual(rulesOf(planOf(base, direct), direct, root), []);
  const far = task('t3', { dependencies: ['t2'], verificationCommand: cmd });
  assert.deepEqual(rulesOf(planOf(base, mid, far), far, root), []);
  const none = task('t3', { verificationCommand: cmd });
  assert.deepEqual(rulesOf(planOf(base, none), none, root), ['verify-test-scope']);
});

test('checkTask never writes', () => {
  const before = fs.readFileSync(path.join(root, '.ai/ui_specs.md'), 'utf8');
  const t = task('t1', { verificationCommand: 'node tests/test-missing.mjs', specRefs: ['ui_specs.md#x'] });
  checkTask(planOf(t), t, root);
  assert.equal(fs.existsSync(path.join(root, 'tests/test-missing.mjs')), false);
  assert.equal(fs.readFileSync(path.join(root, '.ai/ui_specs.md'), 'utf8'), before);
});

for (const dir of created) fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${passed} plan-check tests passed.`);
