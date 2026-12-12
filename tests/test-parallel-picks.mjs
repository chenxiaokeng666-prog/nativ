import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pickAvailable } from '../src/runner/queue-runner.ts';
import { matchesTarget } from '../src/core/enforcement.ts';
import { pickDisjoint } from '../src/runner/parallel-picks.ts';

const t = (id, ...targetFiles) => ({ id, targetFiles });
const sharesTarget = (a, b) =>
  a.targetFiles.some((x) => b.targetFiles.some((y) => matchesTarget(x, y) || matchesTarget(y, x)));
const ids = (list) => list.map((x) => x.id);

assert.equal(sharesTarget(t('a', 'src/a.ts'), t('b', 'src/b.ts')), false);
assert.equal(sharesTarget(t('a', 'src/**'), t('b', 'src/b.ts')), true);

// overlap with busy
const busyZ = [t('z', 'x.ts')];
assert.deepEqual(ids(pickDisjoint([t('a', 'x.ts'), t('b', 'y.ts')], busyZ, 5, sharesTarget)), ['b']);
// overlap among candidates: first wins
assert.deepEqual(ids(pickDisjoint([t('a', 'x.ts'), t('b', 'x.ts'), t('c', 'y.ts')], [], 5, sharesTarget)), ['a', 'c']);
// glob vs concrete
const globbed = [t('a', 'src/**'), t('b', 'src/q.ts'), t('c', 'tests/q.mjs')];
assert.deepEqual(ids(pickDisjoint(globbed, [], 5, sharesTarget)), ['a', 'c']);
// limit and order
assert.deepEqual(ids(pickDisjoint([t('a', '1'), t('b', '2'), t('c', '3')], [], 2, sharesTarget)), ['a', 'b']);
assert.deepEqual(pickDisjoint([t('a', '1')], [], 0, sharesTarget), []);
// the queue's available step uses the disjoint pick
assert.deepEqual(ids(pickAvailable([t('a', 'x.ts'), t('b', 'x.ts'), t('c', 'y.ts')], [])), ['a', 'c']);
assert.deepEqual(ids(pickAvailable([t('a', 'x.ts'), t('b', 'y.ts')], busyZ)), ['b']);
const source = readFileSync(new URL('../src/runner/queue-runner.ts', import.meta.url), 'utf8');
assert.match(source, /return pickAvailable\(ready, busy\)/);
console.log('parallel-picks ok');
