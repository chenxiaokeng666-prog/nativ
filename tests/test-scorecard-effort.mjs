import assert from 'node:assert/strict';
import { groupKey, Groups } from '../src/core/scorecard/groups.ts';
import { roleRunEffort } from '../src/runner/role-run.ts';

assert.deepEqual(groupKey('effort', 'w', 'm', 'high'), { effort: 'high' });
assert.deepEqual(groupKey('effort', 'w', 'm', undefined), { effort: 'unknown' });
assert.deepEqual(groupKey('both', 'w', 'm', 'low'), { role: 'w', model: 'm' });
const g = new Groups('effort');
assert.equal(g.get('a', 'b', 'high'), g.get('c', 'd', 'high'));
assert.notEqual(g.get('a', 'b', 'high'), g.get('a', 'b', null));
assert.equal(g.get('a', 'b', null), g.get('a', 'b'));
const e = roleRunEffort('.', 'verifier');
assert.ok(e === null || typeof e === 'string');
console.log('ok');
