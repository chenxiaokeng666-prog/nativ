import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { delegationLine } from '../dist/core/setup/session-context.js';
import { buildSessionContext } from '../dist/core/setup/session-context.js';
import { grantDelegation, revokeDelegation } from '../dist/modules/governance/index.js';
import { resolveState, statePath } from '../dist/modules/state/index.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'delegation-status-'));
const now = new Date();
const DAY = 24 * 60 * 60 * 1000;

assert.equal(delegationLine(root, now), null);

const rec = grantDelegation(root, { by: 'owner', scope: ['lesson'], now });
const line = delegationLine(root, now);
assert.match(line, /^Delegation active until /);
assert.ok(line.includes(rec.until));
assert.ok(line.includes('owner'));
assert.ok(line.includes('lesson'));
assert.equal(delegationLine(root, new Date(now.getTime() + DAY)), null);

const plan = statePath(resolveState(root), 'plan');
fs.mkdirSync(path.dirname(plan), { recursive: true });
fs.writeFileSync(plan, JSON.stringify({ milestones: [] }));
assert.ok(buildSessionContext(root, {}).includes('Delegation active until'));

revokeDelegation(root);
assert.equal(delegationLine(root, now), null);
assert.ok(!buildSessionContext(root, {}).includes('Delegation active'));
console.log('delegation status ok');
