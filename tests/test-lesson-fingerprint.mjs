import assert from 'node:assert/strict';
import { fingerprint, areaOf } from '../src/core/lessons/fingerprint.ts';
import { extractCodes } from '../src/core/verifier/output-digest.ts';

const codes = extractCodes('error TS2322: bad\nENOENT x\nTS2322 again\nsome free text');
assert.deepEqual(codes, ['TS2322', 'ENOENT']);
assert.equal(extractCodes('A TS1111 TS2222 TS3333 TS4444 TS5555 TS6666').length, 5);
assert.deepEqual(extractCodes('nothing here'), []);

const a = fingerprint({ kind: 'verify', area: 'src/core', role: 'backend', codes: ['B1X', 'A1X'] });
const b = fingerprint({ kind: 'verify', area: 'src/core', role: 'backend', codes: ['A1X', 'B1X'] });
assert.equal(a, b);
assert.notEqual(a, fingerprint({ kind: 'verify', area: 'src/app', role: 'backend', codes: ['A1X'] }));
assert.equal(areaOf('src/core/verifier/x.ts'), 'src/core');
assert.equal(areaOf('README.md'), 'README.md');
console.log('lesson fingerprint ok');
