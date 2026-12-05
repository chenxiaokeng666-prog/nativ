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

function messageAgentHtml(p) { return messageAgent(p); }
