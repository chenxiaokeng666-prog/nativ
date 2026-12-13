import './helpers/block-credential-store.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { evaluateEscalation } from '../dist/core/tier1-liaison.js';

delete process.env.GEMINI_API_KEY;
delete process.env.GOOGLE_API_KEY;
delete process.env.ANTHROPIC_API_KEY;
process.env.NATIV_PROVIDER_CHILD = '1';

const ESC13 =
  'Item (2) cannot safely return a distinct timeout result from runTaskVerificationStep without changing its ' +
  'caller AgentSupervisor.runVerification (outside targetFiles). Decision needed: add the file or reduce scope.';

const VERDICT = {
  classification: 'REQUIRE_HUMAN_DECISION',
  riskLevel: 'medium',
  reasoning: 'Needs a decision.',
  humanCard: {
    symptom: 's',
    rootCause: 'r',
    blastRadius: 'b',
    options: [{ id: 'a', label: 'A', outcome: 'o', recommended: true }, { id: 'b', label: 'B', outcome: 'o', recommended: false }],
  },
};

function fixture(record, ledger) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-calib-'));
  const ai = path.join(dir, '.ai');
  fs.mkdirSync(ai, { recursive: true });
  fs.writeFileSync(path.join(ai, 'db_schema.json'), JSON.stringify({ tables: [] }));
  fs.writeFileSync(path.join(ai, 'api_contracts.json'), JSON.stringify({ endpoints: [] }));
  fs.writeFileSync(path.join(ai, 'master_plan.json'), JSON.stringify({ version: '1.0.0', milestones: [] }));
  const rec = { id: 'esc-1', taskId: 'task-x', type: 'architectural_ambiguity', status: 'pending_review', summary: 'Scope', details: ESC13, ...record };
  fs.writeFileSync(path.join(ai, 'escalation.json'), JSON.stringify({ version: '1.0.0', escalations: [rec] }));
  if (ledger) fs.writeFileSync(path.join(ai, '.governor_ledger.json'), JSON.stringify({ 'task-x': ledger }));
  return dir;
}

function deps(reply) {
  const out = JSON.stringify({ type: 'result', is_error: false, api_error_status: null, result: JSON.stringify(VERDICT) });
  return {
    env: {},
    hasBinary: () => true,
    spawn: async () => (reply ? { code: 0, stdout: out, stderr: '', timedOut: false } : { code: 1, stdout: '', stderr: 'down', timedOut: false, notFound: true }),
    fetch: async () => new Response('{}', { status: 503 }),
  };
}

const run = (dir, reply = true) => evaluateEscalation(dir, 'esc-1', { deps: deps(reply) });
const blank = { consecutiveFailures: 0, lastFailureTime: '', patchCount: 0 };

{
  const r = await run(fixture({}));
  assert.equal(r.classification, 'AUTO_RESOLVE', 'scope gap goes to architect review');
  assert.equal(r.providerSaidHuman, true);
  assert.equal(r.reasoning, 'Needs a decision.');
  console.log('ok scope gap stays AUTO_RESOLVE');
}

const stands = {
  'destructive pattern': fixture({ details: 'DROP TABLE users will lose data' }),
  'missing_credential': fixture({ type: 'missing_credential' }),
  'three failed checks': fixture({}, { ...blank, verifyFailures: 3 }),
  'two timeouts': fixture({}, { ...blank, verifyTimeouts: 2 }),
  'non-additive schema patch': fixture({
    proposedPatch: {
      kind: 'contract_patch',
      strategy: 's',
      proposalId: 'p1',
      verificationProof: { passed: true },
      candidate: { target: 'db_schema', operation: 'DROP', path: 'users.columns.x', reason: 'r' },
      original: { target: 'db_schema', operation: 'DROP', path: 'users.columns.x', reason: 'r' },
    },
  }),
};
for (const [name, dir] of Object.entries(stands)) {
  const r = await run(dir);
  assert.equal(r.classification, 'REQUIRE_HUMAN_DECISION', name);
  console.log(`ok ${name} keeps human verdict`);
}

{
  const r = await run(fixture({}), false);
  assert.equal(r.classification, 'AUTO_RESOLVE');
  assert.equal(r.source, 'deterministic');
  console.log('ok provider failure keeps deterministic verdict');
}
