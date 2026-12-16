// The grant key falls back to grant.key in the nativ home when the credential store is unavailable.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { clearCredentialMemo } from '../dist/core/credential-store.js';
import { consumeGrant, credentialStoreKey, lookupGrantKey, mintGrant } from '../dist/core/grants.js';
import { runHookCheck } from '../dist/commands/hook.js';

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

  // The hook refuses a PM-only verb and says why when the key cannot be had; never the key.
  async function refusalFor(grantKeyDeps) {
    const project = path.join(tmp, 'project');
    fs.mkdirSync(path.join(project, '.ai'), { recursive: true });
    fs.mkdirSync(path.join(project, '.nativ'), { recursive: true });
    const payload = {
      hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: project, session_id: 's1',
      tool_input: { command: 'nativ decide lesson 3 approve' },
    };
    let out = '';
    await runHookCheck(project, {
      input: Readable.from([JSON.stringify(payload)]), output: (t) => (out += t),
      cli: 'claude', mode: 'block', env: {}, grantKeyDeps,
    });
    return JSON.parse(out).hookSpecificOutput.permissionDecisionReason;
  }
  const blocker = path.join(tmp, 'not-a-folder');
  fs.writeFileSync(blocker, 'x');
  const unwritable = lookupGrantKey({ credentials: down, home: path.join(blocker, 'home') });
  assert.ok('cause' in unwritable, 'an unwritable home gives a cause');
  assert.match(unwritable.cause, /could not create or read its signing key at .*grant\.key \(\w+\)/);
  const emptyLookup = lookupGrantKey({ credentials: down, home: emptyHome });
  assert.match(emptyLookup.cause, /grant\.key is empty or not a valid key/);
  const badHome = path.join(blocker, 'home');
  const denied = await refusalFor({ credentials: down, home: badHome });
  assert.ok(denied.includes('Only the PM may run this'), `still refuses: ${denied}`);
  assert.ok(denied.includes('signing key') && denied.includes('grant.key'), 'names the cause');
  const deniedEmpty = await refusalFor({ credentials: down, home: emptyHome });
  assert.match(deniedEmpty, /empty or not a valid key/);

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
