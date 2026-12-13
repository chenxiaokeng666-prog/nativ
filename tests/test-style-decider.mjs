import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { decideStyleRule, loadCodeStyle, mergeScan, saveCodeStyle } from '../dist/core/style/style-store.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-style-decider-'));
fs.mkdirSync(path.join(root, '.ai'));
const decision = { rule: 'raw-sql', status: 'pending', evidence: { count: 1, files: ['a.js'] }, decidedAt: null };
saveCodeStyle(root, {
  version: 1, scannedAt: { commit: 'abc1234', date: '2026-11-14', files: 1 }, languages: ['js'],
  formatters: [], project: {}, folders: {}, patterns: [], decisions: [decision],
});
const agent = { kind: 'agent', role: 'architect', provider: 'p', model: 'm' };
const held = { id: 'r1', at: '2026-11-14', role: 'architect', model: 'm', verdict: 'human', reason: 'needs-owner', held: true };

const first = decideStyleRule(root, 'raw-sql', 'nativ', agent);
assert.equal(first.decisions[0].decidedVia, 'agent');
assert.equal(first.decisions[0].decider.kind, 'agent');
const ruled = decideStyleRule(root, 'raw-sql', 'codebase', { kind: 'rule', rule: 'r' });
assert.equal(ruled.decisions[0].decidedVia, 'rule');

const file = loadCodeStyle(root).file;
file.decisions[0].review = held;
saveCodeStyle(root, file);
assert.throws(() => decideStyleRule(root, 'raw-sql', 'nativ', agent), /held/);
assert.throws(() => decideStyleRule(root, 'raw-sql', 'nativ', { kind: 'rule', rule: 'r' }), /held/);
const rescanned = mergeScan(loadCodeStyle(root).file, { ...file, decisions: [{ ...decision }] });
assert.equal(rescanned.decisions[0].review.held, true);
assert.equal(rescanned.decisions[0].decidedVia, 'rule');
saveCodeStyle(root, rescanned);
assert.throws(() => decideStyleRule(root, 'raw-sql', 'nativ', agent), /held/);
const person =decideStyleRule(root, 'raw-sql', 'nativ', { kind: 'person', name: 'Ann', via: 'studio' });
assert.equal(person.decisions[0].decidedVia, 'studio');
assert.equal(person.decisions[0].status, 'nativ');
console.log('style decider ok');
