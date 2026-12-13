import assert from 'node:assert/strict';
import { routeCandidate, candidatesFor, GUARDRAIL_GLOBS, CONTRACTS } from '../src/core/lessons/route.ts';

const cand = (kind, tasks) => ({
  id: kind, kind, evidence: tasks.map((t) => ({ taskId: t, eventId: 'e' + t })),
});
const files = {
  c: ['.ai/db_schema.json'], g: ['AGENTS.md'], h: ['src/hooks/a.ts'],
  s: ['.claude/settings.local.json'], a: ['.claude/agents/x/y.md'],
  d: ['.ai/subagents/backend.md'], r: ['src/core/review/hard-rules-x.ts'],
  p: ['src/core/approval-matrix.ts'], n: ['src/app.ts'],
};
const filesOf = (t) => files[t] ?? [];

assert.ok(GUARDRAIL_GLOBS.length > 5);
assert.deepEqual(CONTRACTS, [
  '.ai/db_schema.json', '.ai/api_contracts.json', '.ai/ui_specs.md',
  '.ai/master_plan.json', '.ai/code_style.json', '.ai/learnings.json',
]);
assert.deepEqual(routeCandidate(cand('violation', ['n']), filesOf), { route: 'lesson' });
assert.deepEqual(routeCandidate(cand('violation', []), filesOf), { route: 'lesson' });
for (const t of ['g', 'h', 's', 'a', 'd', 'r', 'p']) {
  assert.equal(routeCandidate(cand('finding', [t]), filesOf).route, 'human', t);
}
const c = routeCandidate(cand('finding', ['c']), filesOf);
assert.equal(c.route, 'architect');
assert.equal(c.via, 'plan-proposal');
assert.deepEqual(c.paths, ['.ai/db_schema.json']);
for (const t of ['schema_flaw', 'contract_drift']) {
  const r = routeCandidate(cand('escalate:' + t, ['n']), filesOf);
  assert.equal(r.route, 'architect');
  assert.equal(r.via, 'escalation');
}
assert.equal(routeCandidate(cand('escalate:missing_credential', ['n']), filesOf).route, 'lesson');
assert.equal(routeCandidate(cand('escalate', ['n']), filesOf).route, 'lesson');
assert.equal(routeCandidate(cand('escalate:schema_flaw', ['g']), filesOf).route, 'human');
assert.equal(routeCandidate(cand('finding', ['c', 'g']), filesOf).route, 'human');
const list = [cand('a', ['n']), cand('b', ['c']), cand('c', ['g'])];
assert.deepEqual(candidatesFor(list, 'lesson', filesOf).map((x) => x.id), ['a']);
assert.deepEqual(candidatesFor(list, 'architect', filesOf).map((x) => x.id), ['b']);
assert.deepEqual(candidatesFor(list, 'human', filesOf).map((x) => x.id), ['c']);
console.log('ok');
