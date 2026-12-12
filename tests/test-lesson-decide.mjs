import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { settleCandidate } from '../src/commands/decide.ts';
import { handleSuggestedLessons } from '../src/server/routes/digest-routes.ts';
import { proposeLearning } from '../src/core/learnings.ts';
import { candidatesFile } from '../src/core/lessons/miner.ts';
import { loadCandidates, saveCandidates } from '../src/core/lessons/candidates.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'decide-'));
fs.mkdirSync(path.join(root, '.ai'), { recursive: true });
const cand = {
  id: 'lc-a', fingerprint: 'fp-a', kind: 'violation', area: 'src/', role: 'backend', codes: [],
  evidence: [], confidence: 0.8, firstAt: '', lastAt: '', status: 'drafted',
};
const file = candidatesFile(root);
fs.mkdirSync(path.dirname(file), { recursive: true });
saveCandidates(file, { candidates: [{ ...cand, status: 'open' }], rejected: {} });
const l = proposeLearning(root, { insight: 'x', source: 'suggested', candidateId: 'lc-a', evidence: [] });
proposeLearning(root, { insight: 'plain' });
assert.equal(handleSuggestedLessons(root).lessons.length, 1);
settleCandidate(root, l.id, 'approve', 1000);
assert.equal(loadCandidates(file).candidates[0].status, 'open');
settleCandidate(root, l.id, 'reject', 1000);
const out = loadCandidates(file);
assert.equal(out.candidates[0].status, 'rejected');
assert.equal(out.rejected['fp-a'], 1000);
console.log('ok');
