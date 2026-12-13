import assert from 'node:assert';
import { measuresFor, formatBenchmarkMeasures } from '../src/core/benchmark.ts';

const j = (score, status = 'judged') => ({ taskId: 't', status, score, at: 'x' });

const m = measuresFor(1500, 'high', [j(4), j(2), j(0, 'not_measured')]);
assert.strictEqual(m.outputTimeMs, 1500);
assert.strictEqual(m.effort, 'high');
assert.strictEqual(m.judgeScore, 3);

const none = measuresFor(10, undefined, []);
assert.strictEqual(none.effort, 'not measured');
assert.strictEqual(none.judgeScore, 'not measured');

assert.match(formatBenchmarkMeasures(none), /Judge score: not measured/);
assert.match(formatBenchmarkMeasures(m), /Effort: high/);
console.log('benchmark evals ok');
