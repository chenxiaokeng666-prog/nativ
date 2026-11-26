import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Tier1Liaison } from '../dist/core/tier1-liaison.js';

delete process.env.GEMINI_API_KEY;
delete process.env.GOOGLE_API_KEY;
delete process.env.ANTHROPIC_API_KEY;
process.env.NATIV_PROVIDER_CHILD = '1';

const candidate = {
  target: 'db_schema', operation: 'ADD', path: 'tables.users.columns.bio',
  value: { name: 'bio', type: 'TEXT', nullable: true }, reason: 'Profiles need a bio',
};

async function run(breakRead) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-digest-read-'));
  const ai = path.join(dir, '.ai');
  fs.mkdirSync(ai, { recursive: true });
  fs.writeFileSync(path.join(ai, 'db_schema.json'), JSON.stringify({
    tables: [{ name: 'users', columns: [{ name: 'id', type: 'UUID', nullable: false }], indexes: [], foreignKeys: [] }],
  }));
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
  const realRead = fs.readFileSync;
  if (breakRead) {
    // Fail only the digest's own reads of db_schema.json after the patch is applied.
    let calls = 0;
    fs.readFileSync = function (p, ...rest) {
      if (String(p).startsWith(dir) && String(p).endsWith('db_schema.json') && ++calls === 1) {
        throw new Error('EIO simulated');
      }
      return realRead.call(this, p, ...rest);
    };
  }
  try {
    await new Tier1Liaison(dir, { config: { autoTriageEnabled: true } }).evaluate('esc-1');
  } finally {
    fs.readFileSync = realRead;
  }
  return JSON.parse(realRead(path.join(ai, 'review_digest.json'), 'utf8')).entries;
}

const ok = await run(false);
assert.equal(ok[0].undo.status, 'available');
assert.equal('value' in ok[0].undo.before, false);

const bad = await run(true);
assert.equal(bad.length, 1, 'exactly one digest entry is written');
assert.equal(bad[0].undo.status, 'unavailable', 'a read error never offers undo');
assert.match(bad[0].summary, /undo unavailable: contract read failed/);
console.log('ok');
