// Architect review of PM proposals: scope, reviewer model, final blocks and disagreement.
import assert from 'node:assert/strict';
import { reviewRequired, reviewOutcome, approvalRateFlagged } from '../dist/core/pm-review.js';

const pm = { role: 'pm', id: 'pm-1' };
const worker = { role: 'backend', id: 'w-1' };
const calm = Array(20).fill(false).map((_, i) => i % 2 === 0);
const rubber = Array(20).fill(true);

// review scope
assert.equal(reviewRequired(pm, calm), true);
assert.equal(reviewRequired(worker, calm), false);
console.log('ok review scope');

// threshold triggers review
assert.equal(approvalRateFlagged(rubber), true);
assert.equal(approvalRateFlagged(calm), false);
assert.equal(reviewRequired(worker, rubber), true);
console.log('ok threshold triggers review');

// reviewer model differs
const same = reviewOutcome({ pm: 'approve', reviewer: 'approve', pmModel: 'm1', reviewerModel: 'm1' });
assert.equal(same.result, 'human');
const diff = reviewOutcome({ pm: 'approve', reviewer: 'approve', pmModel: 'm1', reviewerModel: 'm2' });
assert.equal(diff.result, 'approved');
console.log('ok reviewer model differs');

// block cannot be overruled
for (const v of ['approve', 'reject']) {
  const o = reviewOutcome({ pm: v, reviewer: 'block', pmModel: 'm1', reviewerModel: 'm2' });
  assert.notEqual(o.result, 'approved');
}
console.log('ok block cannot be overruled');

// disagreement goes to human
const dis = reviewOutcome({ pm: 'approve', reviewer: 'block', pmModel: 'm1', reviewerModel: 'm2' });
assert.equal(dis.result, 'human');
console.log('ok disagreement goes to human');
