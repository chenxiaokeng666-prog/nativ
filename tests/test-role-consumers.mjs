import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SUBAGENT_TYPES } from '../dist/scanner/types.js';
import { isNativRole } from '../dist/core/activity/nativ-roles.js';
import { ARCHITECT_ROLES } from '../dist/core/enforcement.js';
import { ARCHITECT_VERBS } from '../dist/core/enforcement-roles.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

assert.deepEqual([...SUBAGENT_TYPES], [
  'backend', 'frontend', 'database', 'qa-tester', 'flutter-developer', 'devops-agent',
  'security-auditor', 'db-migration', 'documenter', 'database-agent', 'backend-agent',
  'frontend-agent', 'qa-agent',
]);

const lanes = ['architect', 'worker', 'verifier', 'explorer', 'backend', 'frontend', 'database',
  'db-migration', 'devops-agent', 'flutter-developer', 'qa-tester', 'security-auditor',
  'documenter', 'researcher', 'main'];
for (const r of lanes) {
  assert.ok(isNativRole(r), r);
  assert.ok(isNativRole(`nativ:${r}`), r);
}
for (const r of ['pm', 'triage', 'database-agent']) assert.ok(!isNativRole(r), r);
assert.ok(!isNativRole(null));

assert.deepEqual([...ARCHITECT_ROLES].sort(), ['architect', 'nativ:architect']);
assert.deepEqual([...ARCHITECT_VERBS].sort(), ['escalation resolve', 'plan edit']);

const files = ['enforcement-roles.ts', 'enforcement.ts', 'activity/nativ-roles.ts'].map((f) => `../src/core/${f}`);
files.push('../src/scanner/types.ts');
const banned = ['flutter-developer', 'security-auditor', 'qa-tester', 'devops-agent', 'db-migration',
  'escalation resolve', 'plan edit'];
for (const f of files) {
  const src = read(f);
  assert.ok(!src.includes('modules/settings'), f);
  for (const lit of banned) {
    const hits = src.split('\n').filter((l) => l.includes(`'${lit}'`) && !/^\s*(\/\/|\*)/.test(l));
    // The SubagentType union keeps its names; lists must be gone.
    if (f.endsWith('types.ts')) continue;
    assert.equal(hits.length, 0, `${f} still lists ${lit}`);
  }
}
console.log('role consumers ok');
