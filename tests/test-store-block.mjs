// The credential store block answers "not found" here and in child node processes.
import './helpers/block-credential-store.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { isStoreProgram, withBlockInOptions } from './helpers/block-credential-store.mjs';

const WIN_ARGS = ['-NoProfile', '-EncodedCommand', 'AAAA'];

function lookup(cmd, args) {
  return spawnSync(cmd, args, { encoding: 'utf8' });
}

// Match rule
assert.equal(isStoreProgram('/usr/bin/security', []), true);
assert.equal(isStoreProgram('secret-tool', []), true);
assert.equal(isStoreProgram('powershell.exe', WIN_ARGS), true);
assert.equal(isStoreProgram('powershell.exe', ['-NoProfile', '-Command', '1']), false);
assert.equal(isStoreProgram(process.execPath, []), false);

// In this process
const win = lookup('powershell.exe', WIN_ARGS);
assert.equal(win.status, 1);
assert.equal(win.stdout, 'NOTFOUND\n');
const mac = lookup('/usr/bin/security', ['find-generic-password']);
assert.equal(mac.status, 1);
assert.equal(mac.stdout, '');
assert.equal(mac.stderr, '');
const linux = lookup('secret-tool', ['lookup']);
assert.equal(linux.status, 1);

// Other programs still start
const plain = lookup(process.execPath, ['-e', 'process.stdout.write("ok")']);
assert.equal(plain.stdout, 'ok');

// NODE_OPTIONS holds the preload once
const options = process.env.NODE_OPTIONS || '';
const url = new URL('./helpers/block-credential-store.mjs', import.meta.url).href;
assert.equal(options.split(url).length - 1, 1);

// In a child node process that inherits the environment
const childCode = `
import { spawnSync } from 'node:child_process';
const r = spawnSync('powershell.exe', ['-EncodedCommand', 'AAAA'], { encoding: 'utf8' });
process.stdout.write(JSON.stringify([r.status, r.stdout]));
`;
const child = spawnSync(process.execPath, ['--input-type=module', '-e', childCode], {
  encoding: 'utf8',
  env: process.env,
});
assert.equal(child.status, 0);
assert.deepEqual(JSON.parse(child.stdout), [1, 'NOTFOUND\n']);

// Existing options are kept, and adding twice changes nothing
const added = withBlockInOptions('--no-warnings');
assert.ok(added.startsWith('--no-warnings --import '));
assert.equal(withBlockInOptions(added), added);

console.log('store-block: ok');
