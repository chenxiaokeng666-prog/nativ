// nativ escalation settle: PM-only, grant needed, stage pm only, digest entry with undo.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runEscalationSettle } from '../dist/commands/escalation.js';
import { mintGrant } from '../dist/core/grants.js';
import { listDigest } from '../dist/core/review-digest.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-settle-'));
fs.mkdirSync(path.join(root, '.ai'));
const escFile = path.join(root, '.ai', 'escalation.json');
const esc = (id, extra = {}) => ({
  id, taskId: 't1', type: 'schema_flaw', summary: 's', status: 'pending_review', stage: 'pm', ...extra,
});
fs.writeFileSync(escFile, JSON.stringify({ version: '1', projectName: 'd', escalations: [
  esc('esc-1'), esc('esc-2'), esc('esc-3', { type: 'missing_credential' }),
  esc('esc-4', { stage: 'architect' }), esc('esc-5'),
] }));
const read = (id) => JSON.parse(fs.readFileSync(escFile, 'utf8')).escalations.find((e) => e.id === id);
const key = () => 'k';
const grantDir = path.join(root, '.nativ', 'grants');
const mint = (a) => mintGrant({
  dir: grantDir, verb: 'escalation settle', args: a, keyProvider: key, caller: 'pm', sessionId: 's',
});
const run = (id, opts = {}) => {
  const args = `${id} --notes ${opts.notes ?? 'covered'}`;
  return runEscalationSettle(id, root, { notes: 'covered', ...opts, keyProvider: key, args });
};
const grantFor = (id, notes = 'covered') => mint(`${id} --notes ${notes}`);
const saved = process.exitCode;

// no grant refuses
await run('esc-1');
assert.equal(read('esc-1').status, 'pending_review', 'no grant refuses');

// pm settles with grant
grantFor('esc-1');
await run('esc-1');
assert.equal(read('esc-1').status, 'resolved', 'pm settles with grant');
const entries = listDigest(root, {}).value.entries;
assert.equal(entries.length, 1);
assert.equal(entries[0].ref, 'esc-1');
assert.equal(entries[0].undo.status, 'available');

// pass to architect
grantFor('esc-2');
await run('esc-2', { to: 'architect' });
assert.equal(read('esc-2').stage, 'architect', 'pass to architect');
assert.equal(read('esc-2').status, 'pending_review');

// credential not settleable
grantFor('esc-3');
await run('esc-3');
assert.equal(read('esc-3').status, 'pending_review', 'credential not settleable');

// architect stage refused
grantFor('esc-4');
await run('esc-4');
assert.equal(read('esc-4').status, 'pending_review', 'architect stage refused');

// notes required
mint('esc-5 --notes ');
await run('esc-5', { notes: ' ' });
assert.equal(read('esc-5').status, 'pending_review');

process.exitCode = saved;
fs.rmSync(root, { recursive: true, force: true });
console.log('escalation-settle: ok');
