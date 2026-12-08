import assert from 'node:assert/strict';
import { loadDriver } from '../src/db/introspector.ts';

await assert.rejects(
  () => loadDriver('nativ-no-such-driver-xyz', () => import('nativ-no-such-driver-xyz')),
  /"nativ-no-such-driver-xyz".*nativ parts on db/,
);
const other = new Error('boom');
await assert.rejects(() => loadDriver('x', async () => { throw other; }), /boom/);
assert.equal(await loadDriver('x', async () => 5), 5);
console.log('ok');
const inner = Object.assign(new Error("Cannot find package 'inner-dep' imported from x"), {
  code: 'ERR_MODULE_NOT_FOUND',
});
await assert.rejects(() => loadDriver('drv', async () => { throw inner; }), (e) => e === inner);
