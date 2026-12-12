import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkSecretCoverage, looksLikeCredential } from '../dist/core/secret-coverage.js';

// Names only: placeholder files are created empty and never read.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-secret-coverage-'));
const names = ['credentials.json', 'cert.p12', 'a/b/store.pfx', 'id_rsa', 'app.keystore', '.npmrc',
  'secrets.yml', '.env', 'server.pem', 'private.key', 'readme.md', '.env.example'];
for (const n of names) {
  fs.mkdirSync(path.dirname(path.join(dir, n)), { recursive: true });
  fs.writeFileSync(path.join(dir, n), '');
}

const findings = checkSecretCoverage(fs.readdirSync(dir, { recursive: true })
  .map((n) => String(n)).filter((n) => fs.statSync(path.join(dir, n)).isFile()));
const flagged = findings.map((f) => f.message.split(' ')[0]).sort();
assert.deepEqual(flagged, ['.npmrc', 'a/b/store.pfx', 'app.keystore', 'cert.p12', 'credentials.json',
  'id_rsa', 'secrets.yml'].sort().map((n) => n).sort());
for (const f of findings) {
  assert.equal(f.id, 'secret-coverage');
  assert.equal(f.severity, 'warn');
  assert.ok(f.fix.length > 0);
}

assert.equal(looksLikeCredential('ID_RSA.pub'), true);
assert.equal(looksLikeCredential('src/index.ts'), false);
assert.deepEqual(checkSecretCoverage(['.env', 'x.pem', 'k.key', '.env.example']), []);
assert.deepEqual(checkSecretCoverage([]), []);
fs.rmSync(dir, { recursive: true, force: true });
console.log('secret-coverage ok');
