import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveVerifyTimeout } from '../dist/core/verify-timeout.js';
import { suiteLimit, DEFAULT_SUITE_TIMEOUT_MS } from '../dist/core/milestone-archive.js';
import { runReviews } from '../dist/core/review/review-run.js';

console.log('--- Settings timeouts ---');
function project(config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-st-'));
  fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.nativ'), { recursive: true });
  if (config) fs.writeFileSync(path.join(dir, '.nativ', 'config.json'), JSON.stringify(config));
  return dir;
}
const plain = { verificationCommand: 'node x.mjs' };
const full = { verificationCommand: 'npm test' };

const none = project();
assert.equal(resolveVerifyTimeout(none, plain).ms, 120_000);
assert.equal(resolveVerifyTimeout(none, full).ms, 900_000);
assert.equal(suiteLimit(none, 'npm test').ms, 1_800_000);
assert.equal(DEFAULT_SUITE_TIMEOUT_MS, 1_800_000);

const set = project({ checks: { timeoutSeconds: 30, fullSuiteGateSeconds: 60, archiveSuiteMinutes: 5 } });
assert.equal(resolveVerifyTimeout(set, plain).ms, 30_000);
assert.equal(resolveVerifyTimeout(set, full).ms, 60_000);
assert.equal(suiteLimit(set, 'npm test').ms, 300_000);
assert.equal(resolveVerifyTimeout(set, { ...plain, verifyTimeoutMs: 7000 }).ms, 7000);
assert.equal(resolveVerifyTimeout(set, plain, 9000).ms, 9000);
assert.equal(suiteLimit(set, 'npm test', 4000).ms, 4000);

const legacy = project({ verify: { timeoutMs: 5000 }, checks: { timeoutSeconds: 30 } });
assert.deepEqual(resolveVerifyTimeout(legacy, plain), { ms: 5000, source: 'config' });
assert.equal(suiteLimit(legacy, 'npm test').ms, 5000);

const bad = project({ checks: { timeoutSeconds: 1, archiveSuiteMinutes: 'x' } });
assert.throws(() => resolveVerifyTimeout(bad, plain), /checks\.timeoutSeconds/);
assert.throws(() => suiteLimit(bad, 'npm test'), /checks\./);
console.log('  ✔ gate and archive limits follow settings');

// Review timeout: the request carries the setting; a bad value throws and frees the lock.
function reviewProject(config) {
  const dir = project(config);
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify({ projectName: 'p', milestones: [] }));
  const at = new Date().toISOString();
  const learning = { id: 'l1', status: 'proposed', insight: 'Use x', createdAt: at, proposedBy: 'backend' };
  fs.writeFileSync(path.join(dir, '.ai', 'learnings.json'), JSON.stringify({ learnings: [learning] }));
  return dir;
}
async function seen(dir) {
  let timeoutMs;
  const complete = async (_r, _root, req) => { timeoutMs = req.timeoutMs; throw new Error('stop'); };
  await runReviews(dir, { deps: { complete } });
  return timeoutMs;
}
assert.equal(await seen(reviewProject()), 120_000);
assert.equal(await seen(reviewProject({ review: { timeoutSeconds: 45 } })), 45_000);
const badReview = reviewProject({ review: { timeoutSeconds: 1 } });
await assert.rejects(() => seen(badReview), /review\.timeoutSeconds/);
assert.equal(fs.existsSync(path.join(badReview, '.nativ', 'review.lock')), false);
console.log('  ✔ review timeout follows settings');
