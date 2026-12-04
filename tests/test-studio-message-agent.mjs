import assert from 'node:assert/strict';
import { createStudio, run } from './helpers/studio-harness.mjs';

const ctx = createStudio();
const messageAgentHtml = (p) => {
  ctx.__arg = p;
  return run(ctx, 'Studio.right.messageAgent(__arg)');
};
const sendWithRollback = (props, text, post, render) => {
  Object.assign(ctx, { __p: props, __t: text, __post: post, __render: render });
  return run(ctx, 'Studio.right.sendWithRollback(__p, __t, __post, __render)');
};

const msg = (o = {}) => ({ id: 'm1', at: 't', from: 'owner', text: 'hi <b>', deliveredAt: null,
  deliveredStep: null, via: null, ...o });
const base = { agents: [{ key: 'w', label: 'worker · 241' }, { key: 'v', label: 'verifier' }],
  selected: 'w', messages: [], agentStep: 0, hasKey: true };

let html = messageAgentHtml({ ...base, messages: [msg({ deliveredAt: 'x', deliveredStep: 7 })] });
assert.ok(html.includes('Delivered at step 7'));
assert.ok(html.includes('aria-pressed="true"') && html.includes('aria-pressed="false"'));
assert.ok(html.includes('hi &lt;b&gt;') && !html.includes('<b>'));
assert.ok(html.includes('Message to worker · 241') && html.includes('aria-label="Send message"'));

html = messageAgentHtml({ ...base, messages: [msg()] });
assert.ok(html.includes('Waiting: hasn&#39;t checked in'));
assert.ok(!messageAgentHtml({ ...base, hasKey: false }).includes('msg-form'));

const renders = [];
await assert.rejects(Promise.resolve().then(async () => {
  const out = await sendWithRollback(base, 'yo', async () => { throw new Error('boom'); },
    (p) => renders.push(p));
  assert.equal(out.messages.length, 0);
  assert.ok(out.error.includes('boom'));
  throw new Error('done');
}), /done/);
assert.ok(messageAgentHtml(renders[0]).includes('Sending...'));
assert.equal(renders[1].messages.length, 0);

const ok = await sendWithRollback(base, 'yo', async () => msg({ id: 'm2', text: 'yo' }), () => {});
assert.equal(ok.messages[0].id, 'm2');
console.log('message-agent ok');
