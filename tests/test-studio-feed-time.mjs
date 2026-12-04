import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createStudio, loadModel, NOW } from './helpers/studio-harness.mjs';
import { wrapPage } from '../src/server/studio-ui/shell/pure.ts';
import { homePage } from '../src/server/studio-ui/pages/home/index.ts';

// Run with `npx tsx tests/test-studio-feed-time.mjs`.
const iso = (m) => new Date(NOW - m * 60_000).toISOString();
const api = {
  milestones: [{ id: 'm1', name: 'One', tasks: [
    { id: 'task-1', title: 'Done thing', status: 'completed', assignedSubagent: 'backend', dependencies: [] },
  ] }],
  telemetry: { taskBreakdowns: [{ taskId: 'task-1', startedAt: iso(9), completedAt: iso(5), durationMs: 240_000 }] },
  runs: [], status: { styleDecisions: [] }, escalations: [], logTail: {},
};
const ctx = createStudio();
ctx.pipe = { session: { human: false }, planChanges: [], lessons: [], queue: null };
ctx.api = () => Promise.resolve({});
loadModel(ctx, api);
vm.runInContext(wrapPage(homePage.script), ctx);
ctx.Studio.repaint = () => {};
const def = ctx.Studio.pages.home;
def.onShow();
await new Promise((r) => setTimeout(r, 0));
const html = def.render({ model: ctx.Studio.model, state: ctx.Studio.state });
assert.ok(html.includes('feed-time'), 'feed row has a time');
assert.ok(!html.includes('&lt;time'), 'time markup is not escaped');
assert.equal(ctx.Studio.resolveHash('#pods', ['home', 'agents']), 'agents');
console.log('Feed time and #pods redirect OK');
