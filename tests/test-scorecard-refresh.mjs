import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eventsDir } from '../dist/core/activity/event-log.js';
import { pruneWithRollup, scoreTasksOf } from '../dist/core/milestone-archive.js';
import { readRollup } from '../dist/core/scorecard/rollup.js';
import { SHARED_PATHS } from '../dist/core/setup/gitignore-block.js';

console.log('--- Scorecard refresh at prune ---');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-refresh-'));
fs.mkdirSync(path.join(root, '.ai'));
const dir = eventsDir(root);
fs.mkdirSync(dir, { recursive: true });
const plan = { milestones: [{ id: 'm1', name: 'm', status: 'active',
  tasks: [{ id: 't1', targetFiles: [] }] }] };
assert.deepEqual(scoreTasksOf(plan), [{ id: 't1', milestoneId: 'm1', targetFiles: [], completed: false }]);

const ev = {
  v: 1, at: '2020-01-01T01:00:00.000Z', kind: 'verify', src: 'cli', lane: { id: 'main' },
  task: { id: 't1' }, data: { pass: true, durationMs: 5 },
};
const old = 'events-2020-01-01-00.jsonl';
fs.writeFileSync(path.join(dir, old), JSON.stringify(ev) + '\n');

const deleted = pruneWithRollup(root, plan);
assert.deepEqual(deleted, [old]);
assert.ok(!fs.existsSync(path.join(dir, old)));
const rollup = readRollup(root);
assert.ok(rollup.tasks.t1, 'the pruned segment was folded into the rollup first');
assert.equal(rollup.coveredThrough, old);

assert.ok(SHARED_PATHS.includes('/.nativ/scorecard.json'));
console.log('ok');
