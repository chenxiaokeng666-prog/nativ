import assert from 'node:assert/strict';
import vm from 'node:vm';
import { agentsScript } from '../src/server/studio-ui/pages/agents/script.ts';
import { agentsPage } from '../src/server/studio-ui/pages/agents/index.ts';

// Run with `npx tsx tests/test-studio-agents.mjs`.
console.log('--- Studio agents page ---');

const body = {
  ok: true,
  notRecorded: 28,
  agents: [
    { key: 'l1', role: 'worker', taskId: 'task-241', provider: 'claude', model: 'sonnet', effort: 'med',
      state: 'working', step: null, doing: 'Editing files', stats: { tasks: 44, firstTryRate: 0.67, costUsd: 1.5 } },
    { key: 'verifier', role: 'verifier', taskId: null, provider: 'codex', model: null, effort: null,
      state: 'idle', step: null, doing: 'Idle', stats: { tasks: 0, firstTryRate: null, costUsd: null } },
    { key: 'architect', role: 'architect', taskId: null, provider: 'claude', model: 'opus', effort: null,
      state: 'idle', step: null, doing: 'Idle', stats: { tasks: 2, firstTryRate: 1, costUsd: 0.2 } },
  ],
};

let page = null;
const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const Studio = {
  ui: { esc },
  tiles: {
    formatPrice: (v) => '$' + v,
    agentRow: (p) => `<div class="agent-row">${esc(p.provider)} ${esc(p.model)} ${esc(p.effort || '')}</div>`,
  },
  registerPage: (id, p) => { page = p; },
  repaint: () => {},
};
const ctx = vm.createContext({ Studio, api: () => Promise.resolve(body), toast: () => {} });
vm.runInContext(agentsScript, ctx);
assert.equal(agentsPage.id, 'agents');

page.onShow();
await new Promise((r) => setTimeout(r, 0));

let html = page.render();
assert.ok(html.includes('All 3'), 'all chip');
assert.ok(html.includes('Working 1'), 'working chip');
assert.ok(html.includes('Idle 2'), 'idle chip');
assert.ok(html.includes('28 older tasks show as "Not recorded"'), 'not recorded count');
assert.ok(html.includes('Worker · task-241'));
assert.ok(html.includes('44 tasks') && html.includes('67% first try'));
assert.equal((html.match(/class="agent-card"/g) || []).length, 3);
console.log('ok all');

page.actions['agents-filter']({ getAttribute: () => 'idle' });
html = page.render();
assert.equal((html.match(/class="agent-card"/g) || []).length, 2);
assert.ok(!html.includes('task-241'));
console.log('ok idle filter');

page.actions['agents-filter']({ getAttribute: () => 'working' });
html = page.render();
assert.equal((html.match(/class="agent-card"/g) || []).length, 1);
assert.ok(html.includes('data-act="agents-transcript"'));
console.log('ok working filter');

let opened = null;
Studio.openTranscript = (run, task) => { opened = [run, task]; };
const attrs = { 'data-run': 'l1', 'data-id': 'task-241' };
page.actions['agents-transcript']({ getAttribute: (n) => attrs[n] });
assert.deepEqual(opened, ['l1', 'task-241']);
console.log('ok transcript opens screen');

body.notRecorded = 0;
page.onShow();
await new Promise((r) => setTimeout(r, 0));
assert.ok(!page.render().includes('Not recorded'));
console.log('ok no note when zero');
