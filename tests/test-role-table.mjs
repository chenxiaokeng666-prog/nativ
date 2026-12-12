import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ROLE_TABLE as direct, laneRoles, assignableRoles } from '../dist/core/roles.js';
import { ROLE_TABLE as viaState, PM_ONLY_VERBS } from '../dist/modules/state/index.js';
import { ROLE_TABLE as viaSettings } from '../dist/modules/settings/index.js';
import { SUBAGENT_TYPES } from '../dist/scanner/types.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

for (const r of direct) {
  assert.equal(typeof r.id, 'string');
  assert.ok(['harness', 'task'].includes(r.kind), r.id);
  assert.ok(r.aliasOf === undefined || typeof r.aliasOf === 'string', r.id);
  assert.ok(r.agentFile === null || typeof r.agentFile === 'string', r.id);
  assert.ok(Array.isArray(r.verbs), r.id);
  assert.ok(['contracts', 'docs', 'none', 'targetFiles'].includes(r.writeScope), r.id);
  assert.ok(r.studioLabel === null || typeof r.studioLabel === 'string', r.id);
  assert.ok(r.lane === null || typeof r.lane === 'string', r.id);
  assert.equal(typeof r.assignable, 'boolean', r.id);
}

const agentFiles = ['architect', 'worker', 'verifier', 'explorer', 'researcher', 'documenter'].map(
  (n) => `${n}.md`,
);
assert.deepEqual(direct.map((r) => r.agentFile).filter(Boolean).sort(), [...agentFiles].sort());
for (const r of direct.filter((e) => e.agentFile)) assert.equal(r.agentFile, `${r.id}.md`);

const architectVerbs = ['plan edit', 'escalation resolve'];
assert.deepEqual(direct.find((r) => r.id === 'architect').verbs, architectVerbs);
// architect verbs unchanged; pm row matches PM_ONLY_VERBS
assert.deepEqual(direct.find((r) => r.id === 'architect').verbs, architectVerbs);
assert.deepEqual(direct.find((r) => r.id === 'pm').verbs, [...PM_ONLY_VERBS]);
for (const r of direct.filter((e) => !['architect', 'pm'].includes(e.id))) {
  assert.deepEqual(r.verbs, [], r.id);
}

const scopes = { architect: 'contracts', documenter: 'docs', researcher: 'none' };
for (const r of direct) assert.equal(r.writeScope, scopes[r.id] ?? 'targetFiles', r.id);

const labels = {
  worker: 'Builds one task', architect: 'Designs contracts', pm: 'Runs the loop',
  verifier: 'Checks milestones', explorer: 'Maps the code', documenter: 'Updates docs',
  researcher: 'Looks things up', triage: 'Sorts escalations',
};
for (const r of direct.filter((e) => e.kind === 'harness')) {
  assert.equal(r.studioLabel, labels[r.id], r.id);
}

const lanes = [
  'architect', 'worker', 'verifier', 'explorer', 'backend', 'frontend', 'database',
  'db-migration', 'devops-agent', 'flutter-developer', 'qa-tester', 'security-auditor',
  'documenter', 'researcher', 'main',
];
assert.deepEqual([...laneRoles()].sort(), [...lanes].sort());
assert.equal(direct.find((r) => r.id === 'pm').lane, 'main');
assert.deepEqual(assignableRoles(), [...SUBAGENT_TYPES]);

assert.equal(direct, viaState);
assert.equal(direct, viaSettings);
assert.ok(!/^\s*import\s/m.test(read('../src/core/roles.ts')));
console.log('role-table ok');
