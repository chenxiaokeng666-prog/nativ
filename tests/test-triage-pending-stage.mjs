import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { skippedEscalations } from '../dist/runner/triage-run.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-triage-stage-'));
fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
const rec = (id, stage, status = 'pending_review') => ({
  id, taskId: 't', type: 'architectural_ambiguity', status, summary: 's', details: '', stage,
});
fs.writeFileSync(path.join(dir, '.ai', 'escalation.json'), JSON.stringify({
  version: '1.0.0',
  escalations: [rec('esc-06', 'pm'), rec('esc-07', 'architect'), rec('esc-08', 'pm'),
    rec('esc-09', 'pm', 'resolved'), rec('esc-10', undefined)],
}));

const skipped = skippedEscalations(dir);
assert.deepEqual(skipped.map((s) => s.escalationId), ['esc-06', 'esc-08']);
assert.match(skipped[0].reason, /PM settles it first/);
console.log('triage pending stage ok');
