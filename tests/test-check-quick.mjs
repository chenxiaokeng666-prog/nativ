// Quick per-file checks: substitution, quoting and the no-match case.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runQuickChecks, shellQuote } from '../src/core/packs/check-quick.ts';
import { parsePack } from '../src/core/packs/pack-schema.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'check-quick-'));
try {
  fs.writeFileSync(path.join(tmp, 'package.json'), '{}');
  const mk = (cmd, perFile) => parsePack({
    id: 'p', name: 'P', formatVersion: 1, detect: { allFiles: ['package.json'] },
    checks: [{ id: 'c', kind: 'unit', command: cmd, ...(perFile ? { perFile: true } : {}) }],
  }, 'p.json');
  assert.equal(shellQuote("a b'c"), `'a b'\\''c'`);
  assert.deepEqual(runQuickChecks(tmp, [mk('node -e "process.exit(0)" {files}', false)], ['a.ts']), []);
  assert.deepEqual(runQuickChecks(tmp, [mk('node -e "0"', true)], []), []);
  const ok = runQuickChecks(tmp, [mk('node -e "0" {files}', true)], ['a b.ts']);
  assert.equal(ok.length, 1);
  assert.equal(ok[0].pass, true);
  assert.ok(ok[0].command.includes("'a b.ts'"));
  const bad = runQuickChecks(tmp, [mk('node -e "process.exit(2)" {files}', true)], ['a.ts']);
  assert.equal(bad[0].pass, false);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('test-check-quick: ok');
