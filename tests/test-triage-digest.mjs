import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Tier1Liaison } from '../dist/core/tier1-liaison.js';
import { undoDigestEntry } from '../dist/core/review/undo.js';
import { finalizeTriage } from '../dist/commands/triage/triage-store.js';

(await import('../dist/modules/contracts/index.js')).registerContractUndo();

// Keep triage offline so the deterministic rule decider is used.
delete process.env.GEMINI_API_KEY;
delete process.env.GOOGLE_API_KEY;
delete process.env.ANTHROPIC_API_KEY;
process.env.NATIV_PROVIDER_CHILD = '1';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-triage-digest-'));
const ai = path.join(dir, '.ai');
fs.mkdirSync(ai, { recursive: true });
fs.writeFileSync(path.join(ai, 'db_schema.json'), JSON.stringify({
  tables: [{ name: 'users', columns: [{ name: 'id', type: 'UUID', nullable: false }], indexes: [], foreignKeys: [] }],
}));
const candidate = {
  target: 'db_schema', operation: 'ADD', path: 'tables.users.columns.bio',
  value: { name: 'bio', type: 'TEXT', nullable: true }, reason: 'Profiles need a bio',
};
fs.writeFileSync(path.join(ai, 'escalation.json'), JSON.stringify({
  version: '1.0.0',
  escalations: [{
    id: 'esc-1', taskId: 'task-profile', status: 'pending_review',
    summary: 'users table has no bio column', details: '',
    proposedPatch: {
      kind: 'contract_patch', proposalId: 'heal-1', strategy: 'add_missing_target',
      rationale: 'Add the column', requiresHumanApproval: true, candidatesEvaluated: 1,
      verificationProof: { isolated: true, method: 'sandbox_governor_replay', passed: true, checks: [],
        verifiedAt: new Date().toISOString(), durationMs: 1 },
      generatedAt: new Date().toISOString(), candidate, original: candidate,
    },
  }],
}));

const result = await new Tier1Liaison(dir, { config: { autoTriageEnabled: true } }).evaluate('esc-1');
assert.equal(result.autoPatchApplied, true);

const digest = JSON.parse(fs.readFileSync(path.join(ai, 'review_digest.json'), 'utf8'));
assert.equal(digest.entries.length, 1);
const entry = digest.entries[0];
assert.equal(entry.kind, 'escalation');
assert.equal(entry.decision, 'applied');
assert.equal(entry.taskId, 'task-profile');
assert.deepEqual(entry.decider, { kind: 'rule', rule: 'TIER1_AUTO_RESOLVED' });
assert.equal(entry.undo.status, 'available');
assert.equal(entry.undo.before.op, 'ADD');
assert.equal(entry.undo.before.path, 'tables.users.columns.bio');
assert.equal('value' in entry.undo.before, false, 'an added path had no value before');
assert.deepEqual(entry.undo.before.applied, candidate.value, 'the written value is recorded');

// Classification and risk are stored on the escalation record.
await finalizeTriage(dir, result);
const stored = JSON.parse(fs.readFileSync(path.join(ai, 'escalation.json'), 'utf8')).escalations[0];
assert.equal(stored.classification, 'AUTO_RESOLVE');
assert.equal(stored.riskLevel, result.riskLevel);

// Undo is refused after a later change to the same path, and works once it is unchanged.
fs.writeFileSync(path.join(ai, 'master_plan.json'), JSON.stringify({
  version: '1.0.0', projectName: 'd', lastUpdated: 'x', overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [
    { id: 'task-profile', title: 't', status: 'pending', dependencies: [], targetFiles: [] },
  ] }],
}));
const schemaFile = path.join(ai, 'db_schema.json');
const schema = JSON.parse(fs.readFileSync(schemaFile, 'utf8'));
const written = JSON.stringify(schema);
schema.tables[0].columns[1].type = 'VARCHAR';
fs.writeFileSync(schemaFile, JSON.stringify(schema));
const refused = undoDigestEntry(dir, entry.id);
assert.equal(refused.ok, false);
assert.equal(refused.code, 'UNDO_REFUSED');
fs.writeFileSync(schemaFile, written);
const undone = undoDigestEntry(dir, entry.id);
assert.equal(undone.ok, true, JSON.stringify(undone));

// Without auto-triage nothing is applied and nothing is logged.
fs.rmSync(path.join(ai, 'review_digest.json'));
const held = await new Tier1Liaison(dir).evaluate('esc-1');
assert.equal(held.autoPatchApplied, false);
assert.equal(fs.existsSync(path.join(ai, 'review_digest.json')), false);

fs.rmSync(dir, { recursive: true, force: true });
console.log('✔ Tier 1 auto-applied patches are written to the digest');
