// Pack detection and suggestions on temp project folders.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  detectPacks, suggestChecks, detectPackageManager, pickTestFile,
} from '../dist/core/packs/pack-detect.js';

const pack = {
  id: 'node-typescript',
  name: 'Node.js with TypeScript',
  formatVersion: 1,
  detect: { allFiles: ['package.json'], packageJson: { anyDependency: ['typescript'] } },
  checks: [
    { id: 'typecheck', kind: 'static-config', command: 'npx tsc --noEmit' },
    { id: 'test-file', kind: 'unit', command: 'npx vitest run {testFile}',
      requires: { packageJson: { anyDependency: ['vitest'] } } },
    { id: 'build-smoke', kind: 'integration', command: '{pm} run build',
      requires: { packageJson: { scripts: ['build'] } } },
  ],
};
const goPack = {
  id: 'go', name: 'Go', formatVersion: 1,
  detect: { allFiles: ['go.mod'] },
  checks: [{ id: 'vet', kind: 'static-config', command: 'go vet ./...' }],
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-detect-'));
const write = (name, text) => fs.writeFileSync(path.join(tmp, name), text);
write('package.json', JSON.stringify({
  devDependencies: { typescript: '5', vitest: '1' },
  scripts: { build: 'tsc' },
}));
write('pnpm-lock.yaml', '');

try {
  assert.equal(detectPackageManager(tmp), 'pnpm');
  assert.deepEqual(detectPacks(tmp, [pack, goPack]).map((p) => p.id), ['node-typescript']);

  const noFile = suggestChecks(tmp, [pack, goPack]);
  assert.deepEqual(noFile.map((s) => s.check), ['typecheck', 'build-smoke']);
  assert.equal(noFile[1].command, 'pnpm run build');

  const withFile = suggestChecks(tmp, [pack], ['src/a.ts', 'tests/test-a.mjs']);
  const unit = withFile.find((s) => s.check === 'test-file');
  assert.equal(unit.command, 'npx vitest run tests/test-a.mjs');

  assert.equal(pickTestFile(['src/a.ts']), null);

  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-detect-empty-'));
  try {
    assert.deepEqual(suggestChecks(empty, [pack, goPack]), []);
    assert.equal(detectPackageManager(empty), 'npm');
  } finally {
    fs.rmSync(empty, { recursive: true, force: true });
  }
  // A package.json that is not valid JSON throws and names the file.
  const broken = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-broken-'));
  try {
    fs.writeFileSync(path.join(broken, 'package.json'), '{nope');
    assert.throws(() => detectPacks(broken, [pack]), /package\.json/);
  } finally {
    fs.rmSync(broken, { recursive: true, force: true });
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('test-pack-detect: ok');
