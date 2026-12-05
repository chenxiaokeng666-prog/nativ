import assert from 'node:assert/strict';
import { createStudio, run } from './helpers/studio-harness.mjs';

// Run with `npx tsx tests/test-studio-message-live.mjs`.
console.log('--- Studio message an agent, live ---');
const ctx = createStudio();
const messageAgent = (p) => { ctx.__p = p; return run(ctx, 'Studio.right.messageAgent(__p)'); };

const agents = [{ key: 'w', label: 'worker · 241' }, { key: 'v', label: 'verifier' }];
const owner = { id: 'm1', at: 't', from: 'owner', text: 'Use renderLane', deliveredAt: null, deliveredStep: null };
const reply = { id: 'say-3', at: 't2', from: 'agent', text: 'Got it' };
const base = { agents, selected: 'w', messages: [owner, reply], agentStep: 7, hasKey: true };

let html = messageAgentHtml(base);
assert.match(html, /class="bubble owner"[^>]*>Use renderLane/);
assert.match(html, /class="bubble" data-id="say-3">Got it/);
assert.match(html, /Delivered on the agent&#39;s next step/);
assert.match(html, /role="group" aria-label="Choose agent"/);
assert.match(html, /<svg/);

html = messageAgentHtml({ ...base, draft: 'half typed' });
assert.match(html, /value="half typed"/);

html = messageAgentHtml({ ...base, agents: [], selected: null });
assert.match(html, /No agent is running to message\./);
assert.doesNotMatch(html, /msg-form/);
console.log('ok replies, delivery line, draft kept and empty wording');

// The live script runs with stubbed page state, so choices and labels can be checked without a DOM.
const { messageLiveScript } = await import('../src/server/studio-ui/shell/right/message-live.ts');
const live = createStudio();
const agent = (key, role, taskId, state = 'working') => ({ key, role, taskId, runId: null, state, step: 1 });
const posts = [];
Object.assign(live, { posts });
run(live, `var names = Studio.names; var pipe = { agents: { agents: [] }, activity: { lanes: [] } };
  Studio.hasKey = function () { return true; };
  function api() { return Promise.resolve({ messages: [], agentStep: 0, events: [] }); }
  function postJson(p, b) { posts.push(b); return Promise.resolve({ message: { id: 'x', from: 'owner', text: b.text } }); }
  ${messageLiveScript}`);
const setAgents = (list, lanes = []) => run(live, `pipe.agents.agents = ${JSON.stringify(list)};
  pipe.activity.lanes = ${JSON.stringify(lanes)}; 0`);
const props = () => run(live, 'JSON.parse(JSON.stringify(Studio.right.messageProps()))');

// A: the choice stays while the agent is live, and an ended agent shows read-only.
setAgents([agent('a', 'worker', 'task-1'), agent('b', 'verifier', null)]);
run(live, "Studio.right.messageEvents.pick('b'); 0");
setAgents([agent('b', 'verifier', null), agent('c', 'worker', 'task-2')]);
assert.equal(props().selected, 'b');
await new Promise((r) => setTimeout(r, 5));
setAgents([agent('c', 'worker', 'task-2')]);
let p = props();
assert.equal(p.selected, 'b');
assert.ok(p.ended && p.agents.every((c) => c.key !== 'b'));
html = messageAgent(p);
assert.match(html, /read-only/);
assert.match(html, /<input id="msg-input" disabled/);
console.log('ok choice kept while live, ended agent is read-only');

// C: the main session is "Project manager", sent on its session lane key; two get start times.
setAgents([agent('lane-main-1', 'pm', null)]);
run(live, "Studio.right.messageEvents.pick('lane-main-1'); Studio.right.messageEvents.send('hello'); 0");
await new Promise((r) => setTimeout(r, 5));
assert.equal(props().agents[0].label, 'Project manager');
assert.equal(posts[0].agent, 'lane-main-1');
setAgents([agent('lane-main-1', 'pm', null), agent('lane-main-2', 'main', null)],
  [{ id: 'lane-main-1', startedAt: '2026-10-04T09:05:00.000Z' }, { id: 'lane-main-2', startedAt: '2026-10-04T11:30:00.000Z' }]);
const labels = props().agents.map((c) => c.label);
assert.deepEqual(labels, ['Project manager · 09:05', 'Project manager · 11:30']);
assert.ok(labels.every((l) => !/main|unknown/i.test(l)));
console.log('ok project manager chip, session lane key, start time suffix');

function messageAgentHtml(p) { return messageAgent(p); }
