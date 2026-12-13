import assert from 'node:assert/strict';
import { STATE_DIRS, newStateDirs, guardBaseline } from './helpers/suite-plan.mjs';
import { SUITE_NAMES } from './run-all.mjs';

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
console.log('run-all state guard ok');
