import assert from 'node:assert/strict';
import { loadDriver } from '../src/db/introspector.ts';

const esm = (pkg) => Object.assign(
  new Error(`Cannot find package '${pkg}' imported from /app/src/db/introspector.ts`),
  { code: 'ERR_MODULE_NOT_FOUND' },
);
const cjs = (pkg) => Object.assign(
  new Error(`Cannot find module '${pkg}'\nRequire stack:\n- /app/index.js`),
  { code: 'MODULE_NOT_FOUND' },
);
const fail = (err) => async () => { throw err; };

// The driver itself is missing: plain message.
for (const make of [esm, cjs]) {
  await assert.rejects(loadDriver('mongodb', fail(make('mongodb'))), /not installed/);
  await assert.rejects(loadDriver('pg', fail(make('pg'))), /not installed/);
  await assert.rejects(loadDriver('mysql2/promise', fail(make('mysql2'))), /not installed/);
  await assert.rejects(loadDriver('mysql2/promise', fail(make('mysql2/promise'))), /not installed/);
}

// A different package whose name starts with the driver name is a real error.
for (const make of [esm, cjs]) {
  for (const [name, other] of [
    ['mongodb', 'mongodb-connection-string-url'],
    ['pg', 'pg-protocol'],
    ['mysql2/promise', 'mysql2-extra'],
    ['mysql2/promise', 'other-pkg'],
  ]) {
    const err = make(other);
    await assert.rejects(loadDriver(name, fail(err)), (e) => e === err);
  }
}
console.log('ok');
