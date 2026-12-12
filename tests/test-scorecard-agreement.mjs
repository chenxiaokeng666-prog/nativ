import assert from 'node:assert/strict';
import { judgeAgreement, agreementLine } from '../src/commands/scorecard-render.ts';

const judged = (taskId, score) => ({ taskId, status: 'judged', score });
const rated = (taskId, score) => ({ taskId, score, at: 'x' });

// No judgements: nothing to show.
assert.equal(judgeAgreement([], []), null);
assert.equal(agreementLine(null), '');

// Below 10 ratings: uncalibrated.
const few = judgeAgreement([rated('a', 4)], [judged('a', 3)]);
assert.equal(few.ratings, 1);
assert.equal(few.calibrated, false);
assert.equal(agreementLine(few), 'judge uncalibrated (1 of 10 ratings)');

// 10 ratings: shows difference and correlation.
const ids = 'abcdefghij'.split('');
const ratings = ids.map((id, i) => rated(id, (i % 5) + 1));
const judgements = ids.map((id, i) => judged(id, (i % 5) + 1));
const full = judgeAgreement(ratings, judgements);
assert.equal(full.calibrated, true);
assert.equal(full.meanAbsDiff, 0);
assert.equal(full.rankCorrelation, 1);
assert.match(agreementLine(full), /10 human ratings, mean difference 0\.00, rank correlation 1\.00/);

console.log('scorecard agreement ok');
