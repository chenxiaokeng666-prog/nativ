import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eventsDir, pruneEvents } from '../dist/core/activity/event-log.js';
import { refreshRollup, readRollup, scoresWithRollup } from '../dist/core/scorecard/rollup.js';
import { foldScorecard } from '../dist/core/scorecard/fold.js';

console.log('--- Scorecard rollup ---');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-rollup-'));
fs.mkdirSync(path.join(root, '.ai'));
const dir = eventsDir(root);
fs.mkdirSync(dir, { recursive: true });
const tasks = [{ id: 't1', milestoneId: 'm1', targetFiles: [] }];
const verify = (at, pass) => ({
  v: 1, at, kind: 'verify', src: 'cli', lane: { id: 'main' }, task: { id: 't1' },
  data: { pass, durationMs: 5 },
});
const day = new Date().toISOString().slice(0, 10);
const seg = `events-${day}-00.jsonl`;
const write = (name, evs) =>
  fs.writeFileSync(path.join(dir, name), evs.map((e) => JSON.stringify(e) + '\n').join(''));
const rollupFile = path.join(root, '.nativ', 'scorecard.json');
const first = verify(`${day}T01:00:00.000Z`, true);
write(seg, [first]);

assert.equal(refreshRollup(root, tasks), true);
const before = fs.readFileSync(rollupFile, 'utf8');
assert.equal(refreshRollup(root, tasks), true);
assert.equal(fs.readFileSync(rollupFile, 'utf8'), before);
const rollup = readRollup(root);
assert.equal(rollup.coveredThrough, seg);
assert.deepEqual(rollup.tasks.t1.attempts, foldScorecard([first], tasks).tasks[0].attempts);

// The rollup survives pruning of its segment and still merges newer events.
const later = verify(`${day}T02:00:00.000Z`, true);
write(`events-${day}-01.jsonl`, [later]);
fs.unlinkSync(path.join(dir, seg));
const got = scoresWithRollup(root, [later], tasks);
assert.equal(got.length, 1);
assert.equal(got[0].firstTry, true);

// A held lock is skipped without error.
const lock = path.join(root, '.nativ', 'scorecard.lock');
fs.mkdirSync(lock);
assert.equal(refreshRollup(root, tasks), false);
fs.rmdirSync(lock);

// Prune keeps segments newer than the watermark past the age limit.
const old = 'events-2000-01-01-00.jsonl';
const old2 = 'events-2000-01-02-00.jsonl';
write(old, [verify('2000-01-01T00:00:00.000Z', true)]);
write(old2, [verify('2000-01-02T00:00:00.000Z', true)]);
assert.deepEqual(pruneEvents(root, { coveredThrough: old }), [old]);
assert.ok(fs.existsSync(path.join(dir, old2)));
assert.deepEqual(pruneEvents(root, { coveredThrough: old2 }), [old2]);

fs.rmSync(root, { recursive: true, force: true });
console.log('Scorecard rollup tests passed');
