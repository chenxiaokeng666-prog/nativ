// The grant key falls back to grant.key in the nativ home when the credential store is unavailable.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { clearCredentialMemo } from '../dist/core/credential-store.js';
import { consumeGrant, credentialStoreKey, mintGrant } from '../dist/core/grants.js';

const KEY_RE = /^[0-9a-f]{64}$/;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'grant-key-'));

// A Linux secret-tool that cannot start: the store is unavailable, as on WSL.
const down = {
  platform: 'linux',
  spawn: () => ({ status: null, stdout: '', stderr: '', error: new Error('ENOENT') }),
};

// A working Linux store: a map behind secret-tool's lookup and store calls.
function workingStore() {
  const saved = new Map();
  const spawn = (cmd, args, opts) => {
    const account = args[args.indexOf('account') + 1];
    if (args[0] === 'store') {
      saved.set(account, opts.input);
      return { status: 0, stdout: '', stderr: '' };
    }
    if (saved.has(account)) return { status: 0, stdout: saved.get(account), stderr: '' };
    return { status: 1, stdout: '', stderr: '' };
  };
  return { saved, credentials: { platform: 'linux', spawn } };
}

// Runs fn with stdout and stderr captured, so a test can show the key is never printed.
function captured(fn) {
  const printed = [];
  const streams = [process.stdout, process.stderr];
  const writers = streams.map((s) => s.write);
  for (const s of streams) {
    s.write = (chunk) => {
      printed.push(String(chunk));
      return true;
    };
  }
  try {
    return { value: fn(), printed: printed.join('') };
  } finally {
    streams.forEach((s, i) => {
      s.write = writers[i];
    });
  }
}

try {
  // With the store down, the first call creates grant.key, owner-only, and returns its key.
  clearCredentialMemo();
  const home = path.join(tmp, 'home-down');
  const keyFile = path.join(home, 'grant.key');
  const fallback = { credentials: down, home };
  const first = captured(() => credentialStoreKey(fallback));
  assert.match(first.value ?? '', KEY_RE, 'a 32-byte key in hex');
  assert.ok(fs.existsSync(keyFile), 'grant.key created in the nativ home');
  assert.equal(fs.readFileSync(keyFile, 'utf8'), first.value, 'the file holds the returned key');
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(keyFile).mode & 0o777, 0o600, 'mode 600');
  }

  // A second call reads the same file.
  const second = captured(() => credentialStoreKey(fallback));
  assert.equal(second.value, first.value, 'same key on a later call');

  // mintGrant then consumeGrant succeed with the file key, which the grant never holds.
  const keyProvider = () => credentialStoreKey(fallback);
  const grantDir = path.join(tmp, 'grants');
  const req = { dir: grantDir, verb: 'decide', args: 'lesson 3 approve', keyProvider };
  const minted = captured(() => mintGrant({ ...req, caller: 'pm', sessionId: 's1' }));
  assert.ok(minted.value, 'grant minted');
  assert.ok(!fs.readFileSync(minted.value, 'utf8').includes(first.value), 'key not in the grant');
  const consumed = captured(() => consumeGrant(req));
  assert.equal(consumed.value.ok, true, 'grant consumed');
  for (const run of [first, second, minted, consumed]) {
    assert.ok(!run.printed.includes(first.value), 'key never printed');
  }

  // A key file another process made first is read, not replaced.
  const raceHome = path.join(tmp, 'home-race');
  fs.mkdirSync(raceHome);
  const otherKey = 'ab'.repeat(32);
  fs.writeFileSync(path.join(raceHome, 'grant.key'), otherKey);
  assert.equal(credentialStoreKey({ credentials: down, home: raceHome }), otherKey);
  assert.equal(fs.readFileSync(path.join(raceHome, 'grant.key'), 'utf8'), otherKey, 'kept');

  // An empty key file, as from a writer that has not finished, gives no key and no grant.
  const emptyHome = path.join(tmp, 'home-empty');
  fs.mkdirSync(emptyHome);
  fs.writeFileSync(path.join(emptyHome, 'grant.key'), '');
  const emptyKey = () => credentialStoreKey({ credentials: down, home: emptyHome });
  assert.equal(emptyKey(), null, 'an empty file is no key');
  assert.equal(mintGrant({ ...req, keyProvider: emptyKey, caller: 'pm', sessionId: 's1' }), null);

  // With a working store the key lives in the store and no file is created.
  clearCredentialMemo();
  const store = workingStore();
  const storeHome = path.join(tmp, 'home-store');
  const viaStore = { credentials: store.credentials, home: storeHome };
  const stored = credentialStoreKey(viaStore);
  assert.match(stored ?? '', KEY_RE, 'store key created');
  assert.equal(store.saved.get('nativ-grant-key'), stored, 'saved in the store');
  assert.equal(credentialStoreKey(viaStore), stored, 'same store key on a later call');
  assert.ok(!fs.existsSync(path.join(storeHome, 'grant.key')), 'no key file with a working store');
} finally {
  clearCredentialMemo();
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('test-grant-key-fallback: ok');
