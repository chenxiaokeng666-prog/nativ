import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTimingsFile, formatSlowest, formatWallTime } from './helpers/suite-timing.mjs';
import { JOB_SUITES } from './helpers/job-suites.mjs';
import { resolveState, statePath } from '../dist/modules/state/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const file = buildTimingsFile({
  commit: 'abc', mode: 'serial', jobs: 1, totalMs: 10000, startupMs: 2000,
  suites: [{ name: 'a', ms: 100, code: 0 }, { name: 'b', ms: 900, code: 1 }],
});
assert.equal(file.v, 1);
assert.deepEqual(file.suites[0], { name: 'a', ms: 100, code: 0 });
const lines = formatSlowest(file, 1);
assert.ok(lines.some((l) => l.includes('b')));
assert.ok(!lines.some((l) => l.endsWith('  a')));
assert.ok(lines.join('\n').includes('20%'));
assert.ok(Array.isArray(JOB_SUITES));

const base = { commit: 'a', jobs: 4, totalMs: 492000, startupMs: 1, suites: [] };
const par = buildTimingsFile({ ...base, mode: 'parallel', previousSerialMs: 1600000 });
assert.equal(par.serialTotalMs, 1600000);
assert.equal(formatWallTime(par), 'Wall time 8m12s (parallel, 4 jobs); last serial run 26m40s');
const fresh = buildTimingsFile({ ...base, mode: 'parallel' });
assert.ok(!('serialTotalMs' in fresh));
assert.equal(formatWallTime(fresh), 'Wall time 8m12s (parallel, 4 jobs)');
const ser = buildTimingsFile({ ...base, mode: 'serial', jobs: 1, previousSerialMs: 5 });
assert.equal(ser.serialTotalMs, 492000);

const real = statePath(resolveState(root), 'testTimings');
const realBefore = existsSync(real) ? readFileSync(real) : null;
const tmp = mkdtempSync(path.join(os.tmpdir(), 'timings-'));
try {
  const r = spawnSync(process.execPath, ['tests/run-all.mjs', 'role-registry'], {
    cwd: root, encoding: 'utf8', env: { ...process.env, NATIV_TEST_TIMINGS_DIR: tmp },
  });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const out = path.join(tmp, 'test-timings.json');
  assert.ok(existsSync(out), `missing ${out}`);
  const saved = JSON.parse(readFileSync(out, 'utf8'));
  assert.equal(saved.suites[0].name, 'role-registry');
  assert.ok(r.stdout.includes('Slowest'));
  assert.ok(r.stdout.includes('Wall time'));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
const realAfter = existsSync(real) ? readFileSync(real) : null;
assert.deepEqual(realAfter, realBefore, 'real test-timings.json was changed');
console.log('suite-timing ok');
