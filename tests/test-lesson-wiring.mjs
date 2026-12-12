import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mineThenPrune } from '../src/app/lesson-mining.ts';
import { draftAfterMining } from '../src/app/lesson-draft.ts';
import { candidatesFile } from '../src/core/lessons/miner.ts';
import { loadCandidates, saveCandidates } from '../src/core/lessons/candidates.ts';
import { loadLearnings } from '../src/core/learnings.ts';

function fresh() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wiring-'));
  fs.mkdirSync(path.join(root, '.ai'), { recursive: true });
  const store = { rejected: {}, candidates: [{
    id: 'a', fingerprint: 'a', kind: 'violation', area: 'src/', role: 'backend', codes: [],
    confidence: 0.8, evidence: [{ taskId: 'n', eventId: 'e-n' }], firstAt: '', lastAt: '', status: 'open',
  }] };
  fs.mkdirSync(path.dirname(candidatesFile(root)), { recursive: true });
  saveCandidates(candidatesFile(root), store);
  return { root, store };
}
const files = new Map([['n', ['src/x.ts']]]);

// Drafting marks the candidate and proposes a suggested learning.
const ok = fresh();
await draftAfterMining(ok.root, ok.store, files, async () => 'Keep x small.');
const drafted = loadCandidates(candidatesFile(ok.root)).candidates[0];
assert.equal(drafted.status, 'drafted');
assert.ok(drafted.learningId);
assert.equal(loadLearnings(ok.root).learnings[0].source, 'suggested');

// A failing provider rejects, leaves the candidate open and never stops the prune.
const bad = fresh();
const boom = async () => { throw new Error('provider down'); };
await assert.rejects(draftAfterMining(bad.root, bad.store, files, boom), /provider down/);
assert.equal(loadCandidates(candidatesFile(bad.root)).candidates[0].status, 'open');
assert.ok(Array.isArray(mineThenPrune(bad.root, { milestones: [] }, boom)));
await new Promise((r) => setTimeout(r, 20));
console.log('ok');
