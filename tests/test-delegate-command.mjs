import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  runDelegateGrant, runDelegateRevoke, runDelegateStatus,
} from '../dist/commands/delegate.js';
import { readDelegation } from '../dist/modules/governance/index.js';
import { HUMAN_ONLY_COMMANDS } from '../dist/modules/state/command-policy.js';

delete process.env.NATIV_ROLE;
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'delegate-cmd-'));
fs.mkdirSync(path.join(root, '.ai'));
const owner = { interactive: true, yes: true };

const logs = [];
const errors = [];
console.log = (...a) => logs.push(a.join(' '));
console.error = (...a) => errors.push(a.join(' '));
const reset = () => { logs.length = 0; errors.length = 0; process.exitCode = 0; };

// status with nothing granted
reset();
runDelegateStatus(root);
assert.equal(logs.join('\n'), 'no delegation');

// an agent role is refused
process.env.NATIV_ROLE = 'worker';
reset();
await runDelegateGrant(root, owner);
assert.equal(process.exitCode, 1);
assert.equal(readDelegation(root), null);
delete process.env.NATIV_ROLE;

// no terminal is refused
reset();
process.stdin.isTTY = false;
await runDelegateGrant(root, { yes: true });
assert.match(errors.join('\n'), /needs an interactive terminal/);
assert.equal(readDelegation(root), null);

// grant records who, when, until and scope, and prints the end time
reset();
await runDelegateGrant(root, { ...owner, scope: 'lesson' });
const rec = readDelegation(root);
assert.deepEqual(rec.scope, ['lesson']);
assert.ok(rec.by && rec.at && rec.until);
assert.ok(logs.join('\n').includes(rec.until));

// status shows the end time
reset();
runDelegateStatus(root);
assert.match(logs.join('\n'), new RegExp(`active until ${rec.until}`));

// a bad scope fails and keeps the record
reset();
await runDelegateGrant(root, { ...owner, scope: 'nope' });
assert.equal(process.exitCode, 1);

// revoke by an agent is refused, by the owner works
process.env.NATIV_ROLE = 'pm';
reset();
await runDelegateRevoke(root, owner);
assert.ok(readDelegation(root));
delete process.env.NATIV_ROLE;
reset();
await runDelegateRevoke(root, owner);
assert.equal(readDelegation(root), null);

assert.ok(HUMAN_ONLY_COMMANDS.includes('delegate grant'));
assert.ok(HUMAN_ONLY_COMMANDS.includes('delegate revoke'));
process.stdout.write('delegate command ok\n');
