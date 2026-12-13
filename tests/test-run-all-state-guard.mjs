import assert from 'node:assert/strict';
import { STATE_DIRS, newStateDirs } from './helpers/suite-plan.mjs';
import { SUITE_NAMES } from './run-all.mjs';

assert.deepEqual(STATE_DIRS, ['.ai', '.nativ']);
assert.deepEqual(newStateDirs([], []), []);
assert.deepEqual(newStateDirs([], ['.ai']), ['.ai']);
assert.deepEqual(newStateDirs(['.ai'], ['.ai', '.nativ']), ['.nativ']);
assert.deepEqual(newStateDirs(['.ai', '.nativ'], ['.ai', '.nativ']), []);
assert.ok(SUITE_NAMES.includes('run-all-state-guard'));
console.log('run-all state guard ok');
