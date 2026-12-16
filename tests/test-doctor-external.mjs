// doctor and doctor --fix in an external project leave the project tree alone.
// Run with: node --import tsx tests/test-doctor-external.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-doctor-ext-'));
const home = path.join(tmp, 'home');
process.env.NATIV_HOME = home;

const { initProject } = await import('../src/tools/init.js');
const { runDoctorChecks } = await import('../src/tools/doctor.js');
const { resolveState } = await import('../src/modules/state/state-paths.js');

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

function freshRepo() {
  const dir = path.join(tmp, 'proj');
  fs.mkdirSync(dir);
  git(dir, 'init', '-q');
  git(dir, 'config', 'user.email', 't@example.com');
  git(dir, 'config', 'user.name', 't');
  fs.writeFileSync(path.join(dir, 'README.md'), '# demo\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'first');
  return dir;
}

const noBinaries = {
  hasBinary: () => false,
  runVersion: () => ({ ok: false, output: '' }),
  mcpList: () => null,
};

function assertNoInTree(dir, label) {
  for (const inTree of ['.ai', '.nativ']) {
    assert.equal(fs.existsSync(path.join(dir, inTree)), false, `${label}: ${inTree} in tree`);
  }
}

try {
  const dir = freshRepo();
  const run = initProject(dir, {});
  assert.equal(run.failed, false, run.errors.join('\n'));
  assertNoInTree(dir, 'after init');
  const stateDir = resolveState(dir, { home }).stateDir;

  const plain = await runDoctorChecks(dir, { ...noBinaries });
  const text = plain.report.checks.map((c) => c.message).join('\n');
  assert.ok(!/\.nativ[\\/]config\.json/.test(text), `config.json reported:\n${text}`);
  assert.ok(!/\.ai[\\/]/.test(text), `legacy .ai/ named:\n${text}`);
  assertNoInTree(dir, 'after doctor');

  await runDoctorChecks(dir, { ...noBinaries, fix: true });
  assertNoInTree(dir, 'after doctor --fix');
  assert.ok(fs.existsSync(stateDir), 'state dir must still exist');
  const bare = path.join(tmp, 'bare');
  fs.mkdirSync(bare);
  git(bare, 'init', '-q');
  const emptyHome = path.join(tmp, 'empty-home');
  fs.mkdirSync(emptyHome);
  process.env.NATIV_HOME = emptyHome;
  for (const fix of [false, true]) {
    const run = await runDoctorChecks(bare, { ...noBinaries, fix });
    const project = run.report.checks.find((c) => c.id === 'project');
    assert.equal(project.status, 'fail');
    assert.equal(project.message, 'This folder is not a nativ project yet. Run nativ init.');
    assert.ok(!run.report.checks.some((c) => /\.ai[\\/]|\.nativ/.test(c.message)));
    assert.deepEqual(run.report.fixed, []);
    assert.deepEqual(fs.readdirSync(bare), ['.git'], `fix=${fix}: folder changed`);
  }
  console.log('doctor external: ok');
} finally {
  // Windows can hold git objects read-only or open, so retry
  for (let attempt = 0; ; attempt++) {
    try {
      fs.rmSync(tmp, { recursive: true, force: true });
      break;
    } catch (err) {
      if (attempt >= 20 || (err.code !== 'EPERM' && err.code !== 'EBUSY')) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}
