import assert from 'node:assert/strict';
import * as t from '../dist/core/telemetry.js';

const usage = { inputTokens: 1000, outputTokens: 1000, cacheCreationTokens: 0, cacheReadTokens: 0 };
assert.equal('DEFAULT_TELEMETRY_MODEL' in t, false, 'no default pricing model');
assert.equal(t.computeActualCostUsd('mystery-model', usage), null, 'unknown usage cost is null');
assert.equal(t.priceEstimate('mystery-model', 1000, 1000), null, 'unknown estimate is null');
assert.equal(typeof t.computeActualCostUsd('claude-opus-5-5', usage), 'number', 'known model is priced');

const a = { ...t.emptyActualUsage('mystery-model'), turns: 1, costUsd: null };
const b = { ...t.emptyActualUsage('claude-opus-5-5'), turns: 1, costUsd: 1 };
assert.equal(t.mergeActualUsage(a, b).costUsd, null, 'merging with unknown stays unknown');

const tel = t.loadTelemetry('does-not-exist.json');
tel.tasks.push(
  { taskId: 'a', title: 'a', assignedSubagent: 'x', startedAt: 'x', durationMs: 1, status: 'completed', actualUsage: a },
  { taskId: 'b', title: 'b', assignedSubagent: 'x', startedAt: 'x', durationMs: 1, status: 'completed', actualUsage: b },
);
t.recomputeTelemetrySummary(tel);
assert.equal(tel.summary.actualSpendUsd, 1, 'sum skips unpriced runs');
assert.equal(tel.summary.unpricedRuns, 1, 'unpriced runs are counted');
console.log('✔ unknown prices stay unknown');
