import { testHome } from './helpers/test-home.mjs';
// checks try: runs a pack check in a clean copy and records the proof.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tryCheck, hashCommand } from '../dist/core/packs/pack-proof.js';
import { statePath, resolveState } from '../dist/modules/state/index.js';

// Reads the go:probe entries of the checkProofs state file, asserting its location.
function readProbeEntries() {
  const file = statePath(resolveState(project), 'checkProofs');
  const root = path.resolve(testHome);
  assert.ok(fs.existsSync(file), 'checkProofs file is written');
  assert.ok(path.resolve(file).startsWith(root), `proof file ${file} is inside the test nativ home`);
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const list = Array.isArray(data) ? data : (data.proofs ?? Object.values(data));
  return list.filter((p) => p.pack === 'go' && p.check === 'probe');
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-proof-'));
const project = path.join(tmp, 'project');
fs.mkdirSync(project);
const git = (...args) => spawnSync('git', args, { cwd: project, encoding: 'utf8' });
fs.writeFileSync(path.join(project, 'go.mod'), 'module x\n');
git('init', '-q');
git('-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '-A');
git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init');

const pack = (command) => ({
  id: 'go', name: 'Go', formatVersion: 1,
  detect: { allFiles: ['go.mod'] },
  checks: [{ id: 'probe', kind: 'static-config', command }],
});

try {
  assert.equal(hashCommand('a').length, 64, 'hash is a sha256 hex string');
  await assert.rejects(() => tryCheck(project, [pack('node -e 0')], 'nope'), /<pack>:<check>/);
  await assert.rejects(() => tryCheck(project, [pack('node -e 0')], 'go:missing'), /No suggested check/);

  const ok = await tryCheck(project, [pack('node -e "process.exit(0)"')], 'go:probe');
  assert.equal(ok.proof.pass, true);
  assert.equal(ok.proof.pack, 'go');
  assert.equal(ok.proof.check, 'probe');
  assert.equal(ok.proof.commandHash, hashCommand('node -e "process.exit(0)"'));
  assert.match(ok.proof.commit ?? '', /^[0-9a-f]{40}$/);

  const saved = readProbeEntries();
  assert.equal(saved.length, 1, 'exactly one go:probe proof');
  assert.equal(saved[0].pass, true);
  assert.equal(saved[0].commandHash, hashCommand('node -e "process.exit(0)"'));
  assert.match(saved[0].commit ?? '', /^[0-9a-f]{40}$/);

  const bad = await tryCheck(project, [pack('node -e "process.exit(3)"')], 'go:probe');
  assert.equal(bad.proof.pass, false);
  assert.ok(typeof bad.proof.durationMs === 'number');
  assert.ok(!Number.isNaN(Date.parse(bad.proof.at)));
  const replaced = readProbeEntries();
  assert.equal(replaced.length, 1, 'second run replaces, not appends');
  assert.equal(replaced[0].pass, false);

  // Dirty tracked file: the check runs, no proof is written, a warning says so.
  const before = readProbeEntries();
  fs.writeFileSync(path.join(project, 'go.mod'), 'module changed\n');
  const dirty = await tryCheck(project, [pack('node -e "process.exit(0)"')], 'go:probe');
  assert.equal(dirty.proof.pass, true, 'check still runs on a dirty tree');
  assert.ok(dirty.warnings.some((w) => /uncommitted changes/.test(w)), 'warns about uncommitted changes');
  assert.deepEqual(readProbeEntries(), before, 'no proof recorded for a dirty tree');
  git('checkout', '--', 'go.mod');

  // Clean again: the proof is written with the HEAD commit.
  const head = git('rev-parse', 'HEAD').stdout.trim();
  await tryCheck(project, [pack('node -e "process.exit(0)"')], 'go:probe');
  const clean = readProbeEntries();
  assert.equal(clean.length, 1);
  assert.equal(clean[0].commit, head);
  assert.equal(clean[0].pass, true);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('pack-proof tests passed');
