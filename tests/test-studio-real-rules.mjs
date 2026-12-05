import assert from 'node:assert/strict';
import { textIssues, disagreements } from '../scripts/studio-visual/text-rules.mjs';
import { messyAnswers, MESSY_MODEL } from './fixtures/studio-real/project.mjs';

// Run with `npx tsx tests/test-studio-real-rules.mjs`.
console.log('--- Real-data text rules ---');
assert.equal(textIssues('home', 'Model: Haiku 5.5, 42%, 5 Oct').length, 0);
assert.equal(textIssues('home', 'Model: run-9f3c2a71b0').length, 1);
assert.equal(textIssues('home', 'Hit rate 0.4231').length, 1);
assert.equal(textIssues('home', 'Done 2026-10-04T15:45:00.000Z').length, 1);
assert.equal(textIssues('home', 'Cost undefined').length, 1);
assert.equal(disagreements([{ screen: 'a', label: 'Tasks', value: '4' },
  { screen: 'b', label: 'Tasks', value: '5' }]).length, 1);
assert.equal(disagreements([{ screen: 'a', label: 'Tasks', value: '4' },
  { screen: 'b', label: 'Tasks', value: '4' }]).length, 0);
assert.ok(messyAnswers()['/api/pipeline/agents'] && MESSY_MODEL.startsWith('run-'));
console.log('✔ text rules');
