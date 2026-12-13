import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createStudio, loadModel } from './helpers/studio-harness.mjs';
import { wrapPage } from '../src/server/studio-ui/shell/pure.ts';
import { homePage } from '../src/server/studio-ui/pages/home/index.ts';
import { queueScript } from '../src/server/studio-ui/shell/queue.ts';

// Run with `npx tsx tests/test-studio-queue-menu.mjs`: the Home Run/Stop queue button and the palette commands.
console.log('--- Studio queue menu ---');

const api = { milestones: [], telemetry: { taskBreakdowns: [] }, runs: [], status: { styleDecisions: [] },
  escalations: [], logTail: {} };

function homeHtml(pipe, bentoState = '') {
  const ctx = createStudio();
  loadModel(ctx, api);
  ctx.__pipe = pipe;
  vm.runInContext('var pipe = __pipe; function postJson() { return Promise.resolve({}); } function toast() {}', ctx);
  vm.runInContext(wrapPage(homePage.script + bentoState), ctx);
  return vm.runInContext('Studio.pages.home.render({ model: Studio.model, state: Studio.state, ' +
    'fmt: Studio.fmt, ui: Studio.ui })', ctx);
}

const running = { queue: { running: true, state: 'running' }, session: { human: true } };
const stopped = { queue: { running: false, state: 'stopped' }, session: { human: true } };

const on = homeHtml(running);
assert.match(on, /data-act="home-stop-menu"[^>]*aria-haspopup="menu"[^>]*aria-expanded="false"[^>]*>Stop queue</);
assert.doesNotMatch(on, /role="menuitem"/, 'menu is closed until opened');
assert.doesNotMatch(on, /data-act="home-run"/);

const off = homeHtml(stopped);
assert.match(off, /data-act="home-run"[^>]*>(<span[^]*?<\/span>)?Run queue</);
assert.doesNotMatch(off, /home-stop/);

const keyless = homeHtml({ queue: running.queue, session: { human: false } });
assert.doesNotMatch(keyless, /home-run|home-stop/, 'hidden without the session key');

const src = homePage.script;
assert.ok(src.includes('Stop after current tasks') && src.includes('Stop now'), 'menu items');
assert.ok(src.includes("'ArrowDown'") && src.includes("'ArrowUp'") && src.includes("'Escape'"), 'keyboard');
assert.ok(src.includes("focusStop('#home-stop-btn')"), 'focus returns to the button');
assert.ok(src.includes("'Starting...'") && src.includes("'Stopping...'"), 'pending text');

for (const label of ['Run queue', 'Stop queue after current tasks', 'Stop queue now', 'Stop chat agents']) {
  assert.ok(queueScript.includes("'" + label + "'"), 'palette command: ' + label);
}
assert.ok(queueScript.includes('needsKey: true'), 'commands need the session key');
assert.ok(queueScript.includes('enabled: function () { return can(pipe.queue); }'), 'commands list only when runnable');
assert.ok(queueScript.includes('queue-banner-text'), 'long pause banner still painted');
new Function(queueScript);

console.log('PASS: Home Run/Stop queue button and palette commands');
