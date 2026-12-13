import assert from 'node:assert/strict';
import { eventText } from '../dist/core/activity/lane-text.js';

console.log('--- Decision event kind ---');

const base = {
  v: 1, at: '2026-01-02T03:04:05.000Z', src: 'cli', lane: { id: 'cli:terminal' },
};
const decision = (data) => ({ ...base, kind: 'decision', data });

const approved = decision({
  action: 'decide', kind: 'plan_change', ref: 'pc-04', verdict: 'approved',
  deciderKind: 'agent', deciderRole: 'verifier',
});
assert.equal(eventText(approved), 'decision pc-04 approved (verifier)');
console.log('  ok decide with a verdict reads as the lane text');

const held = decision({ action: 'hold', kind: 'lesson', ref: 'l-02', deciderKind: 'human' });
assert.equal(eventText(held), 'decision l-02 hold (human)');
console.log('  ok hold without a verdict falls back to the action');

const undone = decision({
  action: 'undo', kind: 'lesson', ref: 'l-02', deciderKind: 'human', model: 'haiku',
});
assert.equal(eventText(undone), 'decision l-02 undo (human)');
console.log('  ok undo with a model still reads as the lane text');

const noText = decision({ action: 'decide', kind: 'lesson', ref: 'l-03', deciderKind: 'human' });
assert.equal('reason' in noText.data, false);
assert.equal('note' in noText.data, false);
console.log('  ok no reason or note field is stored on the event');

const usage = { ...base, kind: 'usage', data: { model: 'haiku', turns: 1, input: 0, output: 0, cacheRead: 0, cacheCreation: 0 } };
assert.equal(eventText(usage), null);
console.log('  ok bookkeeping events still have no text');
