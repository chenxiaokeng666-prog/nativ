import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createStudio, loadModel } from './helpers/studio-harness.mjs';
import { wrapPage } from '../src/server/studio-ui/shell/pure.ts';
import { homePage } from '../src/server/studio-ui/pages/home/index.ts';

// Run with `npx tsx tests/test-studio-home-queue.mjs`: Home header queue buttons post the right body.
console.log('--- Starting Studio Home queue actions verification ---');

const api = { milestones: [], telemetry: { taskBreakdowns: [] }, runs: [], status: { styleDecisions: [] },
  escalations: [], logTail: {} };

function press(queue, act) {
  const ctx = createStudio();
  loadModel(ctx, api);
  const calls = [];
  ctx.__calls = calls;
  vm.runInContext(`var pipe = { session: { human: true }, queue: ${JSON.stringify(queue)} };
    function postJson(url, body) { __calls.push({ url: url, body: body }); return Promise.resolve({}); }
    function toast() {} Studio.repaint = function () {};`, ctx);
  vm.runInContext(wrapPage(homePage.script), ctx);
  return vm.runInContext(`Studio.pages.home.actions['${act}']()`, ctx).then(() => calls);
}

const [pause] = await press({ state: 'running', running: true }, 'home-pause');
assert.equal(pause.url, '/api/pipeline/queue/pause');
assert.equal(JSON.stringify(pause.body), JSON.stringify({ afterStep: true }));

const [resume] = await press({ state: 'paused_owner', running: true }, 'home-run');
assert.equal(resume.url, '/api/pipeline/queue/pause');
assert.equal(JSON.stringify(resume.body), JSON.stringify({ resume: true }));

const [start] = await press({ state: 'stopped', running: false }, 'home-run');
assert.equal(start.url, '/api/pipeline/queue/start');
assert.equal(JSON.stringify(start.body), JSON.stringify({}));

const [after] = await press({ state: 'running', running: true }, 'home-stop-after');
assert.equal(after.url, '/api/pipeline/queue/stop');
assert.equal(JSON.stringify(after.body), JSON.stringify({ now: false }));

const [now] = await press({ state: 'running', running: true }, 'home-stop-now');
assert.equal(now.url, '/api/pipeline/queue/stop');
assert.equal(JSON.stringify(now.body), JSON.stringify({ now: true }));

console.log('PASS: Home pause, resume, start and stop post the right bodies');
