// suggestChecks skips per-file checks; gate index exports check-quick.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { suggestChecks, parsePack, runQuickChecks, gitChangedFiles } from '../src/modules/gate/index.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cq-follow-'));
try {
  fs.writeFileSync(path.join(tmp, 'package.json'), '{}');
  const pack = parsePack({
    id: 'p', name: 'P', formatVersion: 1, detect: { allFiles: ['package.json'] },
    checks: [
      { id: 'a', kind: 'unit', command: 'echo {files}', perFile: true },
      { id: 'b', kind: 'unit', command: 'echo ok' },
    ],
  }, 'p.json');
  const out = suggestChecks(tmp, [pack]);
  assert.deepEqual(out.map((c) => c.check), ['b']);
  assert.equal(typeof runQuickChecks, 'function');
  assert.equal(typeof gitChangedFiles, 'function');
  const schema = fs.readFileSync('src/core/packs/pack-schema.ts', 'utf8');
  assert.ok(!schema.includes('check-quick'));
  console.log('check-quick followups ok');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
