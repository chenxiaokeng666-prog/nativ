import assert from 'node:assert/strict';
import vm from 'node:vm';
import { modelScript } from '../src/server/studio-ui/shell/model.ts';
import { pulseScript } from '../src/server/studio-ui/shell/pulse.ts';
import { syncScript } from '../src/server/studio-ui/shell/sync.ts';
import { pipelineStateScript } from '../src/server/studio-ui/shell/pipeline-state.ts';
import { ICON_PATHS } from '../src/server/studio-ui/shell/icons.ts';

// Run with `npx tsx tests/test-studio-review-shell.mjs`.
console.log('--- Studio review shell ---');

const plain = (v) => JSON.parse(JSON.stringify(v));
const ctx = vm.createContext({ Studio: { now: () => 0 } });
const build = vm.runInContext(`${modelScript}; buildModel`, ctx);
const task = (id, extra) => ({ id, status: 'blocked', dependencies: [], targetFiles: [], ...extra });
const model = plain(build({
  milestones: [{ id: 'm1', tasks: [
    task('t1', { circuitBreaker: { consecutiveFailures: 3, maxThreshold: 3 } }),
    task('t2', { circuitBreaker: { consecutiveFailures: 1, maxThreshold: 3 } }),
  ] }],
  planChanges: [
    { id: 'pc1', status: 'proposed', review: { held: true } },
    { id: 'pc2', status: 'proposed' },
  ],
  lessons: [
    { id: 'l1', status: 'proposed', review: { held: true } },
    { id: 'l2', status: 'proposed' },
  ],
  digest: { entries: [], unread: 4 },
}));
const kinds = model.needsYou.map((i) => `${i.kind}`);
assert.deepEqual(kinds.sort(), ['lesson', 'plan', 'release']);
assert.equal(model.reviewUnread, 4);

const pctx = vm.createContext({
  Studio: { onPaint() {} }, pipe: { loaded: {} }, live: { mode: 'live' },
  $: () => ({ addEventListener() {} }), esc: String, location: {},
});
const parts = vm.runInContext(`${pulseScript}; pulseParts`, pctx);
const ready = plain(parts({ loaded: true, offline: false, ms: 'm1', running: 0, blocked: 0, decisions: 0, review: 3 }));
assert.deepEqual(ready.counts.map((c) => [c.key, c.n]), [['review', 3]]);

assert.ok(/digest: '\/api\/pipeline\/digest'/.test(pipelineStateScript));
assert.ok(/learnings/.test(pipelineStateScript));
assert.ok(/'digest', 'lessons'/.test(syncScript));
assert.ok(ICON_PATHS.review.startsWith('<path'));
console.log('ok');
