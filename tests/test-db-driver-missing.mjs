import assert from 'node:assert/strict';
import { loadDriver } from '../src/db/introspector.ts';

await assert.rejects(
  () => loadDriver('no-such-driver', () => import('nativ-no-such-driver-xyz')),
  /"no-such-driver".*nativ parts on db/,
);
const other = new Error('boom');
await assert.rejects(() => loadDriver('x', async () => { throw other; }), /boom/);
assert.equal(await loadDriver('x', async () => 5), 5);
console.log('ok');
