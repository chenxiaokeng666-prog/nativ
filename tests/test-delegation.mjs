import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  activeDelegation, grantDelegation, readDelegation, revokeDelegation,
} from '../dist/modules/governance/index.js';
import { resolveState, statePath } from '../dist/modules/state/index.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'delegation-'));
const now = new Date('2026-01-01T00:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

assert.equal(readDelegation(root), null);
const rec = grantDelegation(root, { by: 'owner', now });
assert.equal(new Date(rec.until).getTime() - now.getTime(), DAY);
assert.equal(readDelegation(root).id, rec.id);

assert.ok(activeDelegation(root, 'lesson', new Date(now.getTime() + DAY - 1)));
assert.equal(activeDelegation(root, 'lesson', new Date(now.getTime() + DAY)), null);

const past = new Date(now.getTime() - 1000).toISOString();
assert.throws(() => grantDelegation(root, { by: 'o', until: past, now }), /past/);
const over = new Date(now.getTime() + 14 * DAY + 1000).toISOString();
assert.throws(() => grantDelegation(root, { by: 'o', until: over, now }), /14 day/);
const max = new Date(now.getTime() + 14 * DAY).toISOString();
assert.ok(grantDelegation(root, { by: 'o', until: max, now }));

const MIN = 60 * 1000;
const lasts = (until) => new Date(grantDelegation(root, { by: 'o', until, now }).until) - now;
assert.equal(lasts('90m'), 90 * MIN);
assert.equal(lasts('24h'), DAY);
assert.equal(lasts('3d'), 3 * DAY);
assert.equal(lasts('2026-01-05'), 4 * DAY);
assert.throws(() => grantDelegation(root, { by: 'o', until: '15d', now }), /14 day/);
assert.throws(() => grantDelegation(root, { by: 'o', until: '0m', now }), /past/);
assert.throws(() => grantDelegation(root, { by: 'o', until: 'soon', now }), /duration.*date/);

grantDelegation(root, { by: 'o', scope: ['lesson'], now });
assert.ok(activeDelegation(root, 'lesson', now));
assert.equal(activeDelegation(root, 'plan-change', now), null);

assert.equal(revokeDelegation(root), true);
assert.equal(activeDelegation(root, 'lesson', now), null);
assert.equal(revokeDelegation(root), false);

const file = statePath(resolveState(root), 'delegation');
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, '{not json');
assert.equal(readDelegation(root), null);
assert.equal(activeDelegation(root, 'lesson', now), null);
const badScope = { id: 'x', by: 'o', at: 'a', until: '2999-01-01T00:00:00Z', scope: 'lesson' };
fs.writeFileSync(file, JSON.stringify(badScope));
assert.equal(activeDelegation(root, 'lesson', now), null);
console.log('delegation ok');
