import assert from 'node:assert/strict';
import { matchesTarget } from '../src/core/enforcement.ts';
import { pickDisjoint } from '../src/runner/parallel-picks.ts';

const t = (id, ...targetFiles) => ({ id, targetFiles });
const sharesTarget = (a, b) =>
  a.targetFiles.some((x) => b.targetFiles.some((y) => matchesTarget(x, y) || matchesTarget(y, x)));
const ids = (list) => list.map((x) => x.id);

assert.equal(sharesTarget(t('a', 'src/a.ts'), t('b', 'src/b.ts')), false);
assert.equal(sharesTarget(t('a', 'src/**'), t('b', 'src/b.ts')), true);

// overlap with busy
assert.deepEqual(ids(pickDisjoint([t('a', 'x.ts'), t('b', 'y.ts')], [t('z', 'x.ts')], 5, sharesTarget)), ['b']);
// overlap among candidates: first wins
assert.deepEqual(ids(pickDisjoint([t('a', 'x.ts'), t('b', 'x.ts'), t('c', 'y.ts')], [], 5, sharesTarget)), ['a', 'c']);
// glob vs concrete
assert.deepEqual(ids(pickDisjoint([t('a', 'src/**'), t('b', 'src/q.ts'), t('c', 'tests/q.mjs')], [], 5, sharesTarget)), ['a', 'c']);
// limit and order
assert.deepEqual(ids(pickDisjoint([t('a', '1'), t('b', '2'), t('c', '3')], [], 2, sharesTarget)), ['a', 'b']);
assert.deepEqual(pickDisjoint([t('a', '1')], [], 0, sharesTarget), []);
console.log('parallel-picks ok');
