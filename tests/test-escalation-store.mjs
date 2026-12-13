import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { escalationStore } from '../src/modules/governance/index.ts';
import * as legacy from '../src/governor/store.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'escalation-store-'));
fs.mkdirSync(path.join(root, '.ai'));
const file = path.join(fs.realpathSync(root), '.ai', 'escalation.json');
assert.equal(escalationStore.escalationPath(root), file);
assert.equal(legacy.appendEscalation, escalationStore.appendEscalation);

const build = (taskId) => (id) => ({ id, taskId, type: 'schema_flaw', summary: 's', status: 'pending_review' });
const a = escalationStore.appendEscalation(root, build('t1'), { style: 'sequential' });
const b = escalationStore.appendEscalation(root, build('t1'), { style: 'sequential', position: 'last' });
assert.deepEqual([a, b], ['esc-01', 'esc-02']);
const data = escalationStore.loadEscalationFile(root, 'p');
assert.deepEqual(data.escalations.map((e) => e.id), ['esc-01', 'esc-02']);

assert.deepEqual(escalationStore.closeEscalationsForTask(root, 't1', 'done'), ['esc-01', 'esc-02']);
const history = escalationStore.taskEscalationHistory(root, 't1');
assert.equal(history.length, 2);
assert.equal(history[0].resolutionNotes, 'done');
assert.deepEqual(escalationStore.closeEscalationsForTask(root, 't1', 'again'), []);

fs.rmSync(root, { recursive: true, force: true });
console.log('escalation-store: ok');
