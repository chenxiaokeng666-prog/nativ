import assert from 'node:assert/strict';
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
for (const complexity of ['simple', 'standard', 'complex', undefined]) {
  assert.equal(resolveWorkerModel('.', { complexity, assignedSubagent: 'documenter' }), 'haiku');
}
assert.equal(resolveWorkerModel('.', { complexity: 'standard', assignedSubagent: 'backend' }), 'sonnet');

console.log('Documenter role tests passed');
