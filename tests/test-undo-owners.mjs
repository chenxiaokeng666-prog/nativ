// Review undo reverts plan and escalation records through their owners, not by writing the files.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as planStore from '../dist/modules/plan/plan-store.js';
import * as escalationStore from '../dist/modules/governance/escalation-store.js';
import * as undo from '../dist/core/review/undo.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

assert.equal(typeof planStore.undo, 'function', 'plan-store exports undo');
assert.equal(typeof escalationStore.undoEscalation, 'function', 'escalation-store exports undoEscalation');
assert.equal(typeof undo.undoDigestEntry, 'function', 'old undo export still works');
assert.equal(typeof undo.editPlan, 'function', 'old editPlan export still works');

const undoSrc = read('src/core/review/undo.ts');
assert.match(undoSrc, /planStore\.undo\(root, fn\)/, 'editPlan delegates to the plan owner');
assert.match(undoSrc, /undoEscalation\(root, entry\.ref/, 'escalation undo goes through its owner');
assert.doesNotMatch(undoSrc, /withPlanLockSync/, 'review undo takes no plan lock itself');
assert.doesNotMatch(undoSrc, /'escalations'\)/, 'review undo does not open escalation.json itself');
assert.doesNotMatch(read('src/core/review/undo-plan.ts'), /withPlanLockSync|writeJsonAtomicSync/);

console.log('test-undo-owners: ok');
