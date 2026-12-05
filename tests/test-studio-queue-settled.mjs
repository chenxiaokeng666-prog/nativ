import assert from 'node:assert/strict';
import { pipelineStateScript } from '../dist/server/studio-ui/shell/pipeline-state.js';
import { queuePureScript, queueScript } from '../dist/server/studio-ui/shell/queue.js';

// Every function the pipeline state calls must exist somewhere in the shipped shell scripts.
const shipped = [pipelineStateScript, queuePureScript, queueScript].join('\n');
assert.ok(!/queueSettled/.test(pipelineStateScript), 'pipeline state must not call queueSettled');
assert.ok(!/queueSettled\(/.test(shipped), 'no shell script may call the removed queueSettled');

// The queue part sets pipe.queue and the paint hook repaints from it.
assert.match(pipelineStateScript, /part === 'queue'/);
assert.match(pipelineStateScript, /pipe\.queue = body\.queue \|\| null/);
assert.match(queueScript, /Studio\.onPaint\(paintQueue\)/);
console.log('studio queue settled: ok');
