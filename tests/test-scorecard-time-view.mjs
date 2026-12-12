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
const Studio = {
  ui: { esc: (s) => s },
  names: { role: (s) => s, provider: () => 'u', model: (s) => s, unknown: 'u' },
};
const mergeRows = new Function('Studio', `${summaryScript}; return mergeRows;`)(Studio);
const merged = mergeRows([
  { label: 'a', passed: 1, total: 1, medianWallMs: 100 },
  { label: 'a', passed: 1, total: 1, medianWallMs: 300 },
  { label: 'b', passed: 1, total: 1, medianWallMs: null },
]);
assert.equal(merged[0].wall, 200);
assert.equal(merged[1].wall, null);
console.log('  ok  scorecard time view');
