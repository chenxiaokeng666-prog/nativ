// checks try: runs a pack check in a clean copy and records the proof.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tryCheck, hashCommand } from '../dist/core/packs/pack-proof.js';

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

  const bad = await tryCheck(project, [pack('node -e "process.exit(3)"')], 'go:probe');
  assert.equal(bad.proof.pass, false);
  assert.ok(typeof bad.proof.durationMs === 'number');
  assert.ok(!Number.isNaN(Date.parse(bad.proof.at)));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('pack-proof tests passed');
