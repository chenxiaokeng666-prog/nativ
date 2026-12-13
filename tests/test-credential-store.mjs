import assert from 'node:assert/strict';
import {
  saveApiKey,
  readApiKey,
  hasApiKey,
  deleteApiKey,
  clearCredentialMemo,
} from '../dist/core/credential-store.js';

// Fake store: a map behind a spawn function for the given platform.
function fake(platform) {
  const store = new Map();
  const calls = [];
  const spawn = (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    const ok = (stdout = '') => ({ status: 0, stdout, stderr: '' });
    if (platform === 'linux') {
      const acct = args[args.indexOf('account') + 1];
      if (args[0] === 'store') return (store.set(acct, opts.input), ok());
      if (args[0] === 'clear') return store.delete(acct) ? ok() : { status: 1, stdout: '', stderr: '' };
      return store.has(acct) ? ok(store.get(acct)) : { status: 1, stdout: '', stderr: '' };
    }
    if (platform === 'darwin') {
      if (args[0] === '-i') {
        const m = /-a (\S+) -w "(.*)"\n$/.exec(opts.input);
        store.set(m[1], m[2]);
        return ok();
      }
      const acct = args[args.indexOf('-a') + 1];
      const miss = { status: 44, stdout: '', stderr: 'could not be found' };
      if (args[0] === 'delete-generic-password') return store.delete(acct) ? ok() : miss;
      if (!store.has(acct)) return miss;
      return ok(args.includes('-w') ? store.get(acct) + '\n' : '');
    }
    const [op, acct, ...rest] = opts.input.split('\n');
    if (op === 'set') return (store.set(acct, rest.join('\n')), ok('OK\n'));
    if (op === 'delete') return ok(store.delete(acct) ? 'OK\n' : 'NOTFOUND\n');
    if (!store.has(acct)) return ok('NOTFOUND\n');
    return ok(op === 'has' ? 'OK\n' : `OK\n${store.get(acct)}\n`);
  };
  return { spawn, calls, store, deps: { spawn, platform } };
}

const SECRET = 'sk-test-secret-123';
for (const platform of ['linux', 'darwin', 'win32']) {
  clearCredentialMemo();
  const f = fake(platform);
  assert.equal(readApiKey('anthropic', f.deps), null, platform);
  assert.equal(hasApiKey('openai', f.deps), false, platform);
  const { undo } = saveApiKey('anthropic', SECRET, f.deps);
  assert.equal(readApiKey('anthropic', f.deps), SECRET, platform);
  assert.equal(hasApiKey('anthropic', f.deps), true, platform);
  for (const c of f.calls) {
    assert.ok(!c.args.join(' ').includes(SECRET), `secret in argv on ${platform}`);
    assert.ok(c.opts.timeout > 0, 'timeout set');
  }
  // Memo: a second read makes no new OS call.
  const n = f.calls.length;
  readApiKey('anthropic', f.deps);
  assert.equal(f.calls.length, n);
  // Overwrite then undo restores the previous value.
  const second = saveApiKey('anthropic', 'sk-second', f.deps);
  assert.equal(readApiKey('anthropic', f.deps), 'sk-second', platform);
  second.undo();
  clearCredentialMemo();
  assert.equal(readApiKey('anthropic', f.deps), SECRET, platform);
  // Undo of the first save removes the entry.
  undo();
  clearCredentialMemo();
  assert.equal(readApiKey('anthropic', f.deps), null, platform);
  assert.equal(deleteApiKey('anthropic', f.deps), false, platform);
  saveApiKey('gemini', SECRET, f.deps);
  assert.equal(deleteApiKey('gemini', f.deps), true, platform);
  assert.equal(hasApiKey('gemini', f.deps), false, platform);
}

// Linux: no trailing newline on stdin.
{
  clearCredentialMemo();
  const f = fake('linux');
  saveApiKey('openai', SECRET, f.deps);
  const store = f.calls.find((c) => c.args[0] === 'store');
  assert.equal(store.opts.input, SECRET);
}

// Invalid provider ids never reach a command.
{
  const f = fake('linux');
  for (const bad of ['', 'A', 'a b', 'x;y', 'a'.repeat(65)]) {
    assert.throws(() => readApiKey(bad, f.deps));
  }
  assert.equal(f.calls.length, 0);
}

// Unavailable store throws an error that never carries the secret.
{
  clearCredentialMemo();
  const spawn = () => ({ status: 1, stdout: '', stderr: `boom ${SECRET}` });
  assert.throws(
    () => saveApiKey('openai', SECRET, { spawn, platform: 'linux' }),
    (e) => !String(e.message).includes(SECRET) && e.result === 'unavailable',
  );
  const missing = () => ({ status: null, stdout: '', stderr: '', error: new Error('ENOENT') });
  assert.throws(() => readApiKey('openai', { spawn: missing, platform: 'darwin' }));
}

console.log('credential store tests passed');
