import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runHookSelftest, SELFTEST_CLIS } from '../dist/commands/hook-selftest.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bin = path.join(repo, 'bin', 'cli.js');

for (const cli of SELFTEST_CLIS) {
  const results = runHookSelftest(cli, bin);
  assert.equal(results.length, 3, `${cli} runs three checks`);
  for (const r of results) {
    assert.ok(r.ok, `${cli} ${r.hook}: ${r.actual} (expected ${r.expected}) ${r.detail ?? ''}`);
  }
  console.log(`  ok ${cli}`);
}

const viaCli = spawnSync(process.execPath, [bin, 'hook', 'selftest', '--cli', 'claude'], { encoding: 'utf8' });
assert.equal(viaCli.status, 0, viaCli.stderr + viaCli.stdout);
assert.match(viaCli.stdout, /check deny: deny/);

const missing = path.join(repo, 'nope.mjs');
const broken = spawnSync(process.execPath, [bin, 'hook', 'selftest', '--cli', 'claude', '--bin', missing], {
  encoding: 'utf8',
});
assert.notEqual(broken.status, 0, 'a missing --bin fails');
console.log('hook selftest passed');
