// The stops are decided in code: six stops, a usage limit that waits, a held review that is local.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stopReason, loopAction } from '../dist/runner/stop-rules.js';
import { acquireOrchestrator, readQueueState, stopOnRule } from '../dist/runner/orchestrator.js';

const calm = {};
assert.equal(stopReason(calm), null, 'nothing to stop');

const cases = {
  'task-blocked': { blockedAfterChecks: ['t1'] },
  'destructive-db': { destructiveDbChange: true },
  'missing-credential': { missingCredential: true },
  'critical-escalation': { criticalEscalations: ['e1'] },
  'milestone-check-failed': { milestoneCheckFailures: 2 },
  'rights-suspended': { suspended: true },
};
for (const [code, state] of Object.entries(cases)) {
  assert.equal(stopReason(state)?.code, code, `stop ${code}`);
  assert.ok(stopReason(state).message.length > 10, `${code} has a message`);
}
assert.equal(stopReason({ milestoneCheckFailures: 1 }), null, 'one failed check is not a stop');

// Usage limit waits: never a stop, never paid overage.
const limited = { usageLimit: true };
assert.equal(stopReason(limited), null, 'usage limit is not a stop');
assert.equal(loopAction(limited), 'wait', 'usage limit waits');
assert.equal(loopAction(calm), 'continue');
assert.equal(loopAction(cases['task-blocked']), 'stop');

// A held review blocks only its own task.
const held = { heldReviews: ['t9'] };
assert.equal(stopReason(held), null, 'held review is not a stop');
assert.equal(loopAction(held), 'continue', 'rest keeps running');

// The orchestrator stops through stopReason.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-stop-'));
fs.mkdirSync(path.join(root, '.ai'));
assert.ok(acquireOrchestrator(root, 'cli').ok);
assert.equal(stopOnRule(root, calm), null);
assert.equal(readQueueState(root).stopRequested, false);
const hit = stopOnRule(root, { missingCredential: true });
assert.equal(hit.code, 'missing-credential');
const after = readQueueState(root);
assert.equal(after.stopRequested, true, 'orchestrator asked to stop');
assert.equal(after.stopReason, 'missing-credential');
console.log('✔ stop rules hold');
