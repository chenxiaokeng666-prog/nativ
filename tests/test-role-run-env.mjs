// Every headless role run gets its role in the child environment.
import assert from 'node:assert/strict';
import { runRole, roleEnv } from '../dist/runner/role-run.js';

const ok = { stdout: '{"type":"result","result":"x"}', stderr: '', code: 0 };
for (const role of ['verifier', 'architect', 'documenter', 'pm']) {
  const seen = [];
  await runRole({ role, cwd: process.cwd(), prompt: 'p' }, async (c, a, cwd, r) => {
    seen.push(r);
    return ok;
  });
  assert.deepEqual(seen, [role]);
  assert.equal(roleEnv({ A: '1' }, role).NATIV_ROLE, role);
}

// An injected spawn that ignores the role argument still works.
const legacy = await runRole({ role: 'pm', cwd: process.cwd(), prompt: 'p' }, async () => ok);
assert.equal(legacy.status, 'done');

// The role overrides a stale inherited value.
assert.equal(roleEnv({ NATIV_ROLE: 'architect' }, 'verifier').NATIV_ROLE, 'verifier');
console.log('role-run-env ok');
