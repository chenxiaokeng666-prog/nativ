// Eval calibration: human ratings, agreement with the judge, uncalibrated below 10.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  addRating, loadRatings, calibration, MIN_RATINGS, ratingsPath,
} from '../src/core/evals/ratings.js';
import { runEvalRate } from '../src/commands/eval.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-rate-'));
fs.mkdirSync(path.join(root, '.ai'));
assert.deepEqual(loadRatings(root), []);

assert.throws(() => addRating(root, 'task-1', 6), /1 to 5/);
assert.throws(() => addRating(root, 'task-1', 2.5), /1 to 5/);
addRating(root, 'task-1', 4, 'good');
addRating(root, 'task-1', 5);
assert.equal(loadRatings(root).length, 1, 'a re-rating replaces the old one');
assert.equal(loadRatings(root)[0].score, 5);

const judged = (id, score) => ({ taskId: id, status: 'judged', score, at: 'x' });
const rate = (id, score) => ({ taskId: id, score, at: 'x' });
const few = calibration([rate('a', 5), rate('b', 1)], [judged('a', 4), judged('b', 1)]);
assert.equal(few.pairs, 2);
assert.equal(few.meanAbsDiff, 0.5);
assert.equal(few.calibrated, false);

const ids = Array.from({ length: MIN_RATINGS }, (_, i) => `t${i}`);
const humans = ids.map((id, i) => rate(id, (i % 5) + 1));
const same = calibration(humans, ids.map((id, i) => judged(id, (i % 5) + 1)));
assert.equal(same.calibrated, true);
assert.equal(same.meanAbsDiff, 0);
assert.ok(Math.abs(same.rankCorrelation - 1) < 1e-9);
const flip = calibration(humans, ids.map((id, i) => judged(id, 5 - (i % 5))));
assert.ok(flip.rankCorrelation < 0);
const none = calibration([], []);
assert.equal(none.rankCorrelation, null);

const lonely = Array.from({ length: MIN_RATINGS }, (_, i) => rate(`u${i}`, 3));
assert.equal(calibration(lonely, []).calibrated, false, 'unjudged ratings do not calibrate');
const mixed = calibration([...humans, ...lonely], ids.map((id, i) => judged(id, (i % 5) + 1)));
assert.equal(mixed.calibrated, true);

const bad = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-badrate-'));
fs.mkdirSync(path.join(bad, '.ai'));
const badFile = ratingsPath(bad);
fs.mkdirSync(path.dirname(badFile), { recursive: true });
fs.writeFileSync(badFile, JSON.stringify({ ratings: 'nope' }));
assert.throws(() => loadRatings(bad), /ratings\.json/);

process.exitCode = 0;
await runEvalRate('task-9', '3', root, { interactive: false });
assert.equal(process.exitCode, 1, 'non-interactive use is refused');
process.exitCode = 0;
assert.equal(loadRatings(root).some((r) => r.taskId === 'task-9'), false);
await runEvalRate('task-9', '3', root, { interactive: true, note: 'ok' });
assert.equal(loadRatings(root).find((r) => r.taskId === 'task-9').score, 3);
console.log('eval calibration ok');
