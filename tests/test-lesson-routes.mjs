import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileRoutedCandidates } from '../src/app/lesson-routes.ts';

const dir = mkdtempSync(path.join(tmpdir(), 'lr-'));
const file = path.join(dir, 'cands.json');
const cand = (id, kind, task) => ({
  id, kind, status: 'open', evidence: [{ taskId: task, eventId: 'e' + id }],
});
const store = {
  rejected: {},
  candidates: [
    cand('a', 'finding', 'c'), cand('b', 'escalate:schema_flaw', 'n'),
    cand('c', 'finding', 'g'), cand('d', 'violation', 'n'),
  ],
};
writeFileSync(file, JSON.stringify(store));
const files = { c: ['.ai/db_schema.json'], g: ['AGENTS.md'], n: ['src/x.ts'] };
const calls = { plan: [], esc: [], card: [] };
const deps = {
  proposePlan: (i) => { calls.plan.push(i); return { ok: true }; },
  fileEscalation: (i) => { calls.esc.push(i); return 'esc-1'; },
  openCard: (i) => { calls.card.push(i); },
};
const filesOf = (t) => files[t] ?? [];

const first = fileRoutedCandidates(dir, file, filesOf, deps);
assert.equal(first.filed, 3);
assert.equal(calls.plan.length, 1);
assert.equal(calls.esc.length, 1);
assert.equal(calls.card.length, 1);
const saved = JSON.parse(readFileSync(file, 'utf8'));
assert.ok(saved.candidates.find((c) => c.id === 'a').routedAt);
assert.equal(saved.candidates.find((c) => c.id === 'd').routedAt, undefined);
assert.ok(saved.candidates.every((c) => c.status === 'open' && !c.learningId));

fileRoutedCandidates(dir, file, filesOf, deps);
assert.equal(calls.plan.length + calls.esc.length + calls.card.length, 3);

const bad = { ...deps, proposePlan: () => ({ ok: false, code: 'x', message: 'no' }) };
writeFileSync(file, JSON.stringify({ rejected: {}, candidates: [cand('a', 'finding', 'c')] }));
assert.equal(fileRoutedCandidates(dir, file, filesOf, bad).filed, 0);
assert.equal(JSON.parse(readFileSync(file, 'utf8')).candidates[0].routedAt, undefined);
console.log('ok');
