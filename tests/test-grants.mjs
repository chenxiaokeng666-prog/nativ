import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { runHookCheck } from '../dist/commands/hook.js';
import { consumeGrant, mintGrant } from '../dist/core/grants.js';

const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'grants-'));
fs.mkdirSync(path.join(proj, '.nativ'));
fs.mkdirSync(path.join(proj, '.ai'));
fs.writeFileSync(path.join(proj, '.ai', 'master_plan.json'), JSON.stringify({ milestones: [] }));
const grantDir = path.join(proj, '.nativ', 'grants');
const key = () => 'test-fixed-key';
const noKey = () => null;
const listGrants = () => (fs.existsSync(grantDir) ? fs.readdirSync(grantDir) : []);
const clear = () => fs.rmSync(grantDir, { recursive: true, force: true });

async function hook(payload, env, grantKey = key) {
  let out = '';
  const input = Readable.from([JSON.stringify(payload)]);
  await runHookCheck(proj, { input, output: (t) => (out += t), cli: 'claude', mode: 'block', env, grantKey });
  return out ? JSON.parse(out) : null;
}

const bash = (command, extra = {}) => ({
  hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd: proj,
  session_id: 's1', ...extra,
});
const CMD = 'nativ decide lesson 3 approve';
const denied = (r) => r?.hookSpecificOutput?.permissionDecision === 'deny';
const base = { dir: grantDir, verb: 'decide', args: 'lesson 3 approve', keyProvider: key };

// pm hook mints a grant
clear();
await hook(bash(CMD), {});
const files = listGrants();
assert.equal(files.length, 1, 'pm mints one grant');
const g = JSON.parse(fs.readFileSync(path.join(grantDir, files[0]), 'utf8'));
for (const f of ['verb', 'argsHash', 'caller', 'sessionId', 'exp', 'sig']) assert.ok(g[f], `has ${f}`);
assert.equal(g.caller, 'pm');
assert.ok(!JSON.stringify(g).includes('test-fixed-key'), 'key never stored');
assert.equal(consumeGrant(base).ok, true, 'hook grant consumed by matching args');

// worker and subagent mint nothing
clear();
const sub = await hook(bash(CMD, { agent_type: 'worker' }), {});
const run = await hook(bash(CMD), { NATIV_ROLE: 'backend' });
assert.equal(listGrants().length, 0, 'nothing minted');
assert.ok(denied(sub) && denied(run), 'both denied');

// grant is single use
clear();
mintGrant({ ...base, caller: 'pm', sessionId: 's1' });
assert.equal(consumeGrant(base).ok, true);
assert.equal(consumeGrant(base).ok, false, 'second use refuses');
assert.equal(listGrants().length, 0, 'deleted');

// expired, tampered and mismatched grants refuse
clear();
mintGrant({ ...base, caller: 'pm', sessionId: 's1', now: Date.now() - 120_000 });
assert.equal(consumeGrant(base).ok, false, 'expired');
clear();
mintGrant({ ...base, caller: 'pm', sessionId: 's1' });
const file = path.join(grantDir, listGrants()[0]);
const t = JSON.parse(fs.readFileSync(file, 'utf8'));
fs.writeFileSync(file, JSON.stringify({ ...t, caller: 'pm', exp: t.exp + 99_999 }));
assert.equal(consumeGrant(base).ok, false, 'tampered');
clear();
mintGrant({ ...base, caller: 'pm', sessionId: 's1' });
assert.equal(consumeGrant({ ...base, args: 'lesson 4 approve' }).ok, false, 'wrong args');
assert.equal(consumeGrant({ ...base, keyProvider: () => 'other' }).ok, false, 'wrong key');

// fails closed without key
clear();
await hook(bash(CMD), {}, noKey);
assert.equal(listGrants().length, 0, 'no key, no grant');
const res = consumeGrant({ ...base, keyProvider: noKey });
assert.equal(res.ok, false);
assert.match(res.reason, /only the PM may run this/i);
assert.match(consumeGrant(base).reason, /only the PM may run this/i, 'no grant file');

fs.rmSync(proj, { recursive: true, force: true });
console.log('test-grants: ok');
