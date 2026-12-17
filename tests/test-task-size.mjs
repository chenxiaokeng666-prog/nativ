import assert from 'node:assert/strict';
import { suggestComplexity, historyFor, commandCovers } from '../src/core/task-size.ts';
import { sizeLines } from '../src/commands/task/task-add.ts';

console.log('--- Task size ---');

const file = (path, risk = 'low', covered = true) => ({ path, risk, covered });
const facts = (over = {}) => ({
  files: [file('src/a.ts')], failedAttempts: 0, findings: 0, hasCheck: true, ...over,
});
const has = (s, text) => s.reasons.some((r) => r.includes(text));

// No history: file count and risk alone, and it says so
let s = suggestComplexity(facts());
assert.equal(s.complexity, 'simple');
assert.equal(s.hasHistory, false);
assert.ok(has(s, 'No history'));

// File count
s = suggestComplexity(facts({ files: ['a', 'b', 'c'].map((n) => file(`src/${n}.ts`)) }));
assert.ok(has(s, '3 target files: +1'));
s = suggestComplexity(facts({ files: 'abcdef'.split('').map((n) => file(`src/${n}.ts`)) }));
assert.ok(has(s, 'over 5'));
assert.equal(s.complexity, 'standard');

// Risk
s = suggestComplexity(facts({ files: [file('src/auth.ts', 'high')] }));
assert.ok(has(s, 'High-risk'));
assert.equal(s.complexity, 'standard');
s = suggestComplexity(facts({ files: [file('package.json', 'medium')] }));
assert.ok(has(s, 'Medium-risk'));

// History
s = suggestComplexity(facts({ failedAttempts: 3, findings: 1 }));
assert.equal(s.hasHistory, true);
assert.ok(has(s, 'failed attempt'));
assert.ok(has(s, 'finding'));
assert.equal(s.complexity, 'standard');

// Check coverage
s = suggestComplexity(facts({ files: [file('src/a.ts', 'low', false)] }));
assert.ok(has(s, 'does not name'));
s = suggestComplexity(facts({ hasCheck: false }));
assert.ok(has(s, 'No check'));

// Everything together is complex
s = suggestComplexity(facts({
  files: 'abcdef'.split('').map((n) => file(`src/${n}.ts`, 'high', false)),
  failedAttempts: 3,
  findings: 2,
}));
assert.equal(s.complexity, 'complex');

// Coverage helper
assert.ok(commandCovers('node tests/test-task-size.mjs', 'src/core/task-size.ts'));
assert.ok(commandCovers('node tests/x.mjs', 'tests/x.mjs'));
assert.ok(!commandCovers('npm run build', 'src/core/task-size.ts'));
assert.ok(!commandCovers('', 'src/a.ts'));

// History from events
const events = [
  { kind: 'verify', task: { id: 't1' }, data: { pass: false } },
  { kind: 'verify', task: { id: 't1' }, data: { pass: true } },
  { kind: 'verify', task: { id: 't1' }, data: { pass: false, skipped: true } },
  { kind: 'verify', task: { id: 't2' }, data: { pass: false } },
  { kind: 'finding', task: { id: 't1' }, data: { id: 'f-1' } },
  { kind: 'finding', data: { id: 'f-2', path: 'src/a.ts' } },
  { kind: 'finding', data: { id: 'f-3', path: 'src/other.ts' } },
];
const taskFiles = new Map([['t1', ['src/a.ts']], ['t2', ['src/z.ts']]]);
assert.deepEqual(historyFor(events, taskFiles, ['src/a.ts']), { failedAttempts: 1, findings: 2 });
assert.deepEqual(historyFor(events, taskFiles, ['src/new.ts']), { failedAttempts: 0, findings: 0 });

// Planner value is kept, only compared
const sug = suggestComplexity(facts());
assert.ok(sizeLines(sug, 'complex')[0].includes('size given, kept: complex'));
assert.ok(sizeLines(sug, 'simple')[0].includes('matches'));
assert.ok(sizeLines(sug)[0].includes('stored as complexity'));

console.log('task size ok');
