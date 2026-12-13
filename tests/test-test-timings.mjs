import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { statePath } from '../dist/modules/state/index.js';
import { readTestTimings, slowestSuites } from '../dist/modules/gate/index.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'timings-'));
const loc = { stateDir: dir, settingsDir: dir, projectRoot: dir };
const file = statePath(loc, 'testTimings');

assert.equal(readTestTimings(loc), null, 'null when absent');

fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, '{ nope');
assert.throws(() => readTestTimings(loc), /test-timings\.json/);

fs.writeFileSync(file, JSON.stringify({ v: 2, suites: [] }));
assert.throws(() => readTestTimings(loc), /test-timings\.json/);

const data = {
  v: 1, at: 'now', commit: 'abc', mode: 'serial', jobs: 1, totalMs: 60, startupMs: 5,
  suites: [{ name: 'a', ms: 10, code: 0 }, { name: 'b', ms: 30, code: 0 }, { name: 'c', ms: 20, code: 1 }],
};
fs.writeFileSync(file, JSON.stringify(data));
const read = readTestTimings(loc);
assert.equal(read.commit, 'abc');
assert.deepEqual(slowestSuites(read, 2).map((s) => s.name), ['b', 'c']);

fs.rmSync(dir, { recursive: true, force: true });
console.log('test-test-timings: ok');
