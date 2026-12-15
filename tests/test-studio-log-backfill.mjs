// The shell asks for a log tail only for tasks the runner ran, so a chat-started task makes no 400.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { pipelineStateScript } from '../dist/server/studio-ui/shell/pipeline-state.js';
import { paintScript } from '../dist/server/studio-ui/shell/paint.js';

console.log('--- Studio shell: log tail backfill ---');

const noop = () => {};
const stubEl = { classList: { add: noop, remove: noop }, setAttribute: noop, textContent: '' };

function loadShell() {
  const ctx = {
    window: { matchMedia: null, addEventListener: noop },
    document: { title: '', addEventListener: noop, activeElement: null },
    $: () => stubEl,
    Studio: { setModel: noop, pages: {}, state: {}, ui: {}, fmt: {} },
    buildModel: () => ({}),
    asked: [],
    // The log reply queues a repaint this bare shell cannot run.
    setTimeout: () => 0, clearTimeout: noop, Date, Promise, console,
  };
  ctx.api = (url) => { ctx.asked.push(url); return Promise.resolve({ log: 'tail' }); };
  vm.createContext(ctx);
  vm.runInContext(pipelineStateScript, ctx);
  vm.runInContext(paintScript, ctx);
  return ctx;
}

const ctx = loadShell();
const backfill = () => vm.runInContext('backfillLogs()', ctx);
vm.runInContext(`Studio.model = { running: [{ id: 'chat-task' }, { id: 'run-task' }] };`, ctx);

backfill();
assert.deepEqual(ctx.asked, [], 'nothing is asked before the run list has loaded');

vm.runInContext(`pipe.loaded.runs = true; pipe.runs = [{ taskId: 'run-task', runId: 'r1' }];`, ctx);
backfill();
assert.deepEqual(ctx.asked, ['/api/pipeline/tasks/logs?taskId=run-task&tailLines=20'],
  'only the task the runner ran is asked; the chat-started task is skipped');

backfill();
assert.equal(ctx.asked.length, 1, 'a task is asked once');

vm.runInContext(`pipe.runs.push({ taskId: 'chat-task', runId: 'r2' });`, ctx);
backfill();
assert.equal(ctx.asked[1], '/api/pipeline/tasks/logs?taskId=chat-task&tailLines=20',
  'a skipped task is asked once a run for it appears');

console.log('Studio log backfill tests passed.');
