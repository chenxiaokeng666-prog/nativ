import assert from 'node:assert/strict';
import { staticGuard } from '../dist/core/hooks/static-guard.js';

const call = (command, agent_type) => ({
  tool_name: 'Bash', tool_input: { command }, ...(agent_type ? { agent_type } : {}),
});
const kind = (p) => staticGuard(p)?.kind ?? 'none';
delete process.env.NATIV_ROLE;

// role verb matrix
for (const verb of ['decide x', 'task answer t1', 'escalation settle e1']) {
  assert.equal(kind(call(`nativ ${verb}`, 'worker')), 'deny', `worker ${verb}`);
  assert.equal(kind(call(`nativ ${verb}`, 'nativ:architect')), 'deny', `architect ${verb}`);
  assert.notEqual(kind(call(`nativ ${verb}`)), 'deny', `pm ${verb}`);
}
assert.match(staticGuard(call('nativ decide x', 'worker')).reason, /project manager/);

// wrapped verbs
for (const cmd of ['npx nativ decide x', 'env A=1 nativ decide x', 'bash -c "nativ task answer t1"']) {
  assert.equal(kind(call(cmd, 'worker')), 'deny', cmd);
  assert.notEqual(kind(call(cmd)), 'deny', `pm ${cmd}`);
}

// a worker run (env role) is denied too
process.env.NATIV_ROLE = 'worker';
assert.equal(kind(call('nativ decide x')), 'deny', 'env worker');
process.env.NATIV_ROLE = 'pm';
assert.notEqual(kind(call('nativ decide x')), 'deny', 'env pm');
delete process.env.NATIV_ROLE;

// human-only verbs denied to pm
for (const verb of ['plan agree', 'plan approve', 'plan reject', 'digest undo', 'learn approve 1',
  'learn reject 1', 'style decide x', 'db sync', 'task unlock t1']) {
  assert.equal(kind(call(`nativ ${verb}`)), 'deny', `pm ${verb}`);
  assert.equal(kind(call(`nativ ${verb}`, 'worker')), 'deny', `worker ${verb}`);
}
console.log('static-guard-roles ok');

// card open is PM-only
assert.equal(kind(call('nativ card open --item 3', 'worker')), 'deny', 'worker card open');
assert.equal(kind(call('nativ card open --item 3', 'nativ:architect')), 'deny', 'architect card open');
assert.notEqual(kind(call('nativ card open --item 3')), 'deny', 'pm card open');
process.env.NATIV_ROLE = 'worker';
assert.equal(kind(call('nativ card open --item 3')), 'deny', 'env worker card open');
delete process.env.NATIV_ROLE;
console.log('card open pm only ok');

// codex has no identity field: denied without NATIV_ROLE=pm
const codexKind = (p) => staticGuard(p, 'codex')?.kind ?? 'none';
assert.equal(codexKind(call('nativ decide x')), 'deny', 'codex no role');
assert.equal(codexKind(call('nativ decide x', 'worker')), 'deny', 'codex agent_type');
process.env.NATIV_ROLE = 'pm';
assert.notEqual(codexKind(call('nativ decide x')), 'deny', 'codex pm role');
assert.equal(codexKind(call('nativ decide x', 'worker')), 'deny', 'codex agent_type with pm');
delete process.env.NATIV_ROLE;
console.log('codex denial ok');
