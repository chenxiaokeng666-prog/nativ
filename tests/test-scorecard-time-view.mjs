// Benchmarks summary rows carry a median wall time; the page shows it or "not measured".
import assert from 'node:assert/strict';
import { medianWallByKey } from '../dist/server/routes/scorecard-routes.js';
import { summaryScript } from '../dist/server/studio-ui/pages/benchmarks/summary.js';

const score = (role, model, wallMs) => ({
  doer: { role, model }, time: wallMs === null ? null : { wallMs },
});
const scores = [score('backend', 'm-a', 1000), score('backend', 'm-a', 3000), score('qa', null, null)];
const byRole = medianWallByKey(scores, 'role');
assert.equal(byRole.get('backend'), 2000);
assert.equal(byRole.get('qa') ?? null, null);
assert.equal(medianWallByKey(scores, 'model').get('m-a'), 2000);
assert.ok(summaryScript.includes('medianWallMs'));
assert.ok(summaryScript.includes('not measured'));
console.log('  ok  scorecard time view');
