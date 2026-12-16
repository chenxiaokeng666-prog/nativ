import assert from 'node:assert/strict';
import { STATE_DIRS, newStateDirs, guardBaseline } from './helpers/suite-plan.mjs';
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { SUITE_NAMES, formatNotesReport, notesLeftBehind, runSuiteWithHome } from './run-all.mjs';

assert.deepEqual(STATE_DIRS, ['.ai', '.nativ']);
assert.deepEqual(newStateDirs([], []), []);
assert.deepEqual(newStateDirs([], ['.ai']), ['.ai']);
assert.deepEqual(newStateDirs(['.ai'], ['.ai', '.nativ']), ['.nativ']);
assert.deepEqual(newStateDirs(['.ai', '.nativ'], ['.ai', '.nativ']), []);
assert.ok(SUITE_NAMES.includes('run-all-state-guard'));
// Serial: an earlier leftover is in the baseline, so a later suite is not blamed.
assert.deepEqual(newStateDirs(guardBaseline(true, [], ['.ai']), ['.ai']), []);
assert.deepEqual(newStateDirs(guardBaseline(true, [], ['.ai']), ['.ai', '.nativ']), ['.nativ']);
// Parallel: the run start stays the baseline.
assert.deepEqual(newStateDirs(guardBaseline(false, [], ['.ai']), ['.ai']), ['.ai']);
// Per-suite home: absolute, empty, set for the child only, removed afterwards.
const scratch = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), 'nativ-guard-test-')));
const probe = path.join(scratch, 'probe.mjs');
writeFileSync(probe, [
  "import fs from 'node:fs'; import path from 'node:path';",
  'const h = process.env.NATIV_HOME;',
  'console.log(h, fs.readdirSync(h).length);',
  "if (process.env.LEAVE) fs.mkdirSync(path.join(h, 'projects', '_demo'), { recursive: true });",
].join('\n'));
const suite = { name: 'probe', cmd: process.execPath, args: [probe] };
const before = process.env.NATIV_HOME;
const clean = await runSuiteWithHome(suite, { cwd: scratch, env: { ...process.env } });
const [homeSeen, count] = clean.output.trim().split(' ');
assert.ok(path.isAbsolute(homeSeen));
assert.equal(count, '0');
assert.equal(existsSync(homeSeen), false);
assert.equal(process.env.NATIV_HOME, before);
assert.deepEqual(clean.leftNotes, []);
const dirty = await runSuiteWithHome(suite, { cwd: scratch, env: { ...process.env, LEAVE: '1' } });
assert.deepEqual(dirty.leftNotes, ['_demo']);
assert.equal(clean.code, 0);
assert.equal(dirty.code, 1);
assert.match(dirty.output, /Suite probe left notes.*import tests\/helpers\/test-home\.mjs/);
assert.equal(formatNotesReport([clean]), null);
assert.match(formatNotesReport([clean, dirty]), /left notes.*: probe$/);
assert.deepEqual(notesLeftBehind(path.join(scratch, 'missing')), []);

// Helper: own home while running, gone after exit.
const helper = path.join(import.meta.dirname, 'helpers', 'test-home.mjs');
const run = spawnSync(process.execPath, ['--input-type=module', '-e',
  `import ${JSON.stringify(pathToFileURL(helper).href)}; console.log(process.env.NATIV_HOME);`],
{ encoding: 'utf8', env: { ...process.env, NATIV_HOME: scratch } });
const helperHome = run.stdout.trim();
assert.notEqual(helperHome, scratch);
assert.ok(path.isAbsolute(helperHome));
assert.equal(existsSync(helperHome), false);
rmSync(scratch, { recursive: true, force: true });
console.log('run-all state guard ok');
