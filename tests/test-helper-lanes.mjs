import assert from 'node:assert/strict';
import { agentTypeFields } from '../dist/core/activity/normalize.js';

console.log('--- Helper lanes ---');
assert.deepEqual(agentTypeFields('S', 'claude'), { helperOf: 's:S' });
assert.deepEqual(agentTypeFields('S', 'backend'), { role: 'backend' });
assert.deepEqual(agentTypeFields('S', 'nativ:worker'), { role: 'nativ:worker' });
console.log('  ok agentTypeFields');
