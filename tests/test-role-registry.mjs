import assert from 'node:assert/strict';
import { ROLES } from '../dist/core/settings/schema.js';
import { SUBAGENT_TYPES } from '../dist/scanner/types.js';
import { isRole, canonicalRole, rolesOfKind } from '../dist/modules/settings/index.js';

assert.deepEqual(rolesOfKind('harness'), [...ROLES]);
for (const t of SUBAGENT_TYPES) assert.ok(isRole(t), t);
assert.ok(isRole('nativ:worker'));
assert.ok(!isRole('nobody'));
assert.equal(canonicalRole('database-agent'), 'database');
assert.equal(canonicalRole('nativ:qa-agent'), 'qa-tester');
assert.equal(canonicalRole('worker'), 'worker');
assert.equal(canonicalRole('nobody'), null);
assert.ok(!rolesOfKind('task').includes('documenter'));
console.log('role-registry ok');
