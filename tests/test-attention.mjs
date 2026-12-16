import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listCards, raiseCard, resolveCard } from '../dist/core/attention.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'attention-'));
const actions = [{ id: 'sign_in', label: 'Sign in again', recommended: true }];
const auth = (extra) => ({ kind: 'provider_auth', provider: 'claude', message: 'm', actions, ...extra });

const a = raiseCard(root, auth({ roles: ['backend'], runIds: ['r1'] }));
const b = raiseCard(root, auth({ roles: ['frontend'], runIds: ['r2'], message: 'again' }));
assert.equal(a.id, b.id);
assert.equal(listCards(root).length, 1);
assert.deepEqual(listCards(root)[0].roles, ['backend', 'frontend']);
assert.equal(listCards(root)[0].message, 'again');

raiseCard(root, auth({ provider: 'codex' }));
assert.equal(listCards(root).length, 2);

const lock = { kind: 'locked_model', model: 'm1', roles: ['backend'], message: 'x', actions };
raiseCard(root, lock);
raiseCard(root, lock);
raiseCard(root, { ...lock, roles: ['frontend'] });
assert.equal(listCards(root).length, 4);

resolveCard(root, a.id);
assert.equal(listCards(root).length, 3);
assert.equal(listCards(root, true).length, 4);
assert.ok(listCards(root, true).find((c) => c.id === a.id).resolvedAt);
const again = raiseCard(root, auth({}));
assert.notEqual(again.id, a.id);
assert.throws(() => resolveCard(root, 'nope'), /No attention card/);
console.log('attention ok');
