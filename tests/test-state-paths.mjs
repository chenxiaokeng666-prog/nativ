import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { resolveState, statePath, isStatePath, STATE_NAMES } from '../src/modules/state/index.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'state-paths-'));
fs.mkdirSync(path.join(root, '.ai'));
const loc = resolveState(root);

assert.equal(loc.mode, 'legacy');
assert.equal(loc.projectId, null);
assert.equal(loc.stateDir, path.join(loc.projectRoot, '.ai'));
assert.equal(loc.settingsDir, path.join(loc.projectRoot, '.nativ'));
assert.equal(loc.worktreesDir, path.join(loc.projectRoot, '.worktrees'));

assert.equal(statePath(loc, 'plan'), path.join(loc.stateDir, 'master_plan.json'));
assert.equal(statePath(loc, 'config'), path.join(loc.settingsDir, 'config.json'));
assert.equal(statePath(loc, 'eventsDir'), path.join(loc.settingsDir, 'events'));

assert.equal(isStatePath(loc, statePath(loc, 'dbSchema')), 'contract');
assert.equal(isStatePath(loc, statePath(loc, 'plan')), 'plan');
assert.equal(isStatePath(loc, path.join(loc.stateDir, 'design', 'x.md')), 'contract');
assert.equal(isStatePath(loc, path.join(loc.settingsDir, 'events', 'a.jsonl')), 'record');
assert.equal(isStatePath(loc, path.join(loc.settingsDir, 'keys.local.json')), 'secret');
assert.equal(isStatePath(loc, path.join(loc.projectRoot, 'src', 'a.ts')), null);

const stateFiles = {
  ledger: '.governor_ledger.json',
  answers: 'answers.json',
  lessonCandidates: 'lesson_candidates.json',
  checkProofs: 'check_proofs.json',
  skillMap: 'skill_map.json',
  planAgreement: 'plan_agreement.json',
  judgements: 'judgements.json',
  ratings: 'ratings.json',
};
for (const [name, file] of Object.entries(stateFiles)) {
  assert.equal(statePath(loc, name), path.join(loc.stateDir, file));
  assert.equal(isStatePath(loc, statePath(loc, name)), 'record');
}
assert.equal(statePath(loc, 'grants'), path.join(loc.settingsDir, 'grants'));
assert.equal(isStatePath(loc, path.join(loc.settingsDir, 'grants', 'n.json')), 'record');

const newNames = {
  stop: ['settings', 'stop.json', 'record'],
  conversations: ['settings', 'conversations.json', 'record'],
  notifyState: ['settings', 'notify-state.json', 'record'],
  modelPrices: ['settings', 'model-prices.json', 'settings'],
  scorecardLock: ['settings', 'scorecard.lock', 'record'],
  reviewLock: ['settings', 'review.lock', 'record'],
  queueLock: ['settings', 'queue.lock', 'record'],
  queueLog: ['settings', 'queue.log', 'record'],
  transcriptsDir: ['settings', 'runs/transcripts', 'record'],
  tasteDir: ['state', 'design/taste', 'contract'],
};
for (const [name, [rootKey, rel, kind]] of Object.entries(newNames)) {
  const base = rootKey === 'state' ? loc.stateDir : loc.settingsDir;
  assert.equal(statePath(loc, name), path.join(base, ...rel.split('/')));
  assert.equal(isStatePath(loc, statePath(loc, name)), kind);
}
assert.equal(isStatePath(loc, path.join(loc.settingsDir, 'runs', 'transcripts', 'a.log')), 'record');
assert.equal(isStatePath(loc, path.join(loc.stateDir, 'design', 'taste', 'a.md')), 'contract');

const kinds =new Set(['contract', 'plan', 'record', 'settings', 'secret']);
for (const entry of Object.values(STATE_NAMES)) assert.ok(kinds.has(entry.kind));

fs.rmSync(root, { recursive: true, force: true });
console.log('state-paths: ok');
