import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isDocPath } from '../dist/core/doc-paths.js';
import { resolveWorkerModel } from '../dist/core/model-routing.js';
import { SUBAGENT_TYPES } from '../dist/scanner/types.js';
const BS = String.fromCharCode(92);

console.log('--- Starting Documenter Role Tests ---');

for (const p of ['README.md', 'CHANGELOG.md', 'CONTRIBUTING.md', 'NOTES.md', 'docs/a/b.md', 'docs' + BS + 'guide.md']) {
  assert.equal(isDocPath(p), true, p);
}
const no = ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '.claude/x.md', 'templates/claude-agents/a.md',
  '.ai/plan.json', 'src/a.ts', 'src/README.md', '/etc/x.md', 'C:' + BS + 'x.md', '../x.md', 'docs/../x.md', ''];
for (const p of no) assert.equal(isDocPath(p), false, p);

assert.ok(SUBAGENT_TYPES.includes('documenter'));

// Fixture roots: one with role models set in settings, one with no settings file at all.
function fixtureRoot(roles) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-documenter-'));
  if (roles) {
    fs.mkdirSync(path.join(root, '.ai'));
    fs.mkdirSync(path.join(root, '.nativ'));
    fs.writeFileSync(path.join(root, '.nativ', 'config.json'), JSON.stringify({ roles }));
  }
  return root;
}
const DOC_MODEL = 'placeholder-doc-model';
const withDoc = fixtureRoot({ documenter: { model: DOC_MODEL }, worker: { model: 'sonnet' } });
const unset = fixtureRoot(null);

for (const complexity of ['simple', 'standard', 'complex', undefined]) {
  assert.equal(resolveWorkerModel(withDoc, { complexity, assignedSubagent: 'documenter' }), DOC_MODEL);
  assert.equal(resolveWorkerModel(unset, { complexity, assignedSubagent: 'documenter' }), null);
}
assert.equal(resolveWorkerModel(withDoc, { complexity: 'standard', assignedSubagent: 'backend' }), 'sonnet');
assert.equal(resolveWorkerModel(unset, { complexity: 'standard', assignedSubagent: 'backend' }), null);

fs.rmSync(withDoc, { recursive: true, force: true });
fs.rmSync(unset, { recursive: true, force: true });

console.log('Documenter role tests passed');
