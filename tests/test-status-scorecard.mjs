import assert from 'node:assert/strict';
import { scorecardLine } from '../dist/commands/status.js';

console.log('--- Status scorecard line ---');

const group = (passed, of, gate, viol, high, low) => ({
  firstTry: { passed, of, percent: null },
  gate,
  violations: { tasksWithAny: viol },
  findings: { high, medium: 0, low },
});
const empty = { groups: [] };
assert.equal(scorecardLine(empty), null);
assert.equal(scorecardLine({ groups: [group(0, 0, 0, 0, 0, 0)] }), null);

const card = { groups: [group(3, 4, 1, 2, 1, 1), group(1, 2, 0, 0, 0, 3)] };
assert.equal(
  scorecardLine(card),
  'Scorecard: first try 4 of 6, gate problems 1, violations 2, findings 5',
);
console.log('ok');
