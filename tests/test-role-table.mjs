import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ROLE_TABLE as direct, laneRoles, assignableRoles } from '../dist/core/roles.js';
import { ROLE_TABLE as viaState } from '../dist/modules/state/index.js';
import { ROLE_TABLE as viaSettings } from '../dist/modules/settings/index.js';
import { SUBAGENT_TYPES } from '../dist/scanner/types.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const types = read('../src/core/setup/types.ts');
const laneSrc = read('../src/core/activity/nativ-roles.ts');
const studio = read('../src/server/studio-ui/pages/models/roles.ts');
const verbSrc = read('../src/core/enforcement-roles.ts');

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

const agentFiles = types.match(/AGENT_FILES = \[([^\]]*)\]/)[1].match(/[\w-]+\.md/g);
assert.deepEqual(direct.map((r) => r.agentFile).filter(Boolean).sort(), [...agentFiles].sort());
for (const r of direct.filter((e) => e.agentFile)) assert.equal(r.agentFile, `${r.id}.md`);

const verbs = verbSrc.match(/ARCHITECT_VERBS = new Set\(\[([^\]]*)\]/)[1].match(/'([^']+)'/g);
assert.deepEqual(verbs.map((v) => v.slice(1, -1)), ['plan edit', 'escalation resolve']);
for (const r of direct) {
  assert.deepEqual(r.verbs, r.id === 'architect' ? ['plan edit', 'escalation resolve'] : [], r.id);
}

const scopes = { architect: 'contracts', documenter: 'docs', researcher: 'none' };
for (const r of direct) assert.equal(r.writeScope, scopes[r.id] ?? 'targetFiles', r.id);

for (const r of direct.filter((e) => e.kind === 'harness')) {
  assert.ok(r.studioLabel && studio.includes(r.studioLabel), r.id);
}

const lanes = laneSrc.match(/new Set\(\[([^\]]*)\]/)[1].match(/'([^']+)'/g).map((v) => v.slice(1, -1));
assert.deepEqual([...laneRoles()].sort(), [...lanes].sort());
assert.equal(direct.find((r) => r.id === 'pm').lane, 'main');
assert.deepEqual(assignableRoles(), [...SUBAGENT_TYPES]);

assert.equal(direct, viaState);
assert.equal(direct, viaSettings);
assert.ok(!/^\s*import\s/m.test(read('../src/core/roles.ts')));
console.log('role-table ok');
