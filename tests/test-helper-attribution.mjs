import assert from 'node:assert/strict';
import { isNativRole } from '../dist/core/activity/nativ-roles.js';
import { laneInfos } from '../dist/core/scorecard/attribution.js';

console.log('--- Helper attribution ---');

assert.equal(isNativRole('backend'), true);
assert.equal(isNativRole('nativ:worker'), true);
assert.equal(isNativRole('claude'), false);
console.log('  ok isNativRole');

let n = 0;
const ev = (lane, kind, data, extra = {}) => ({
  v: 1, at: new Date(Date.UTC(2026, 0, 1, 0, 0, n++)).toISOString(),
  src: 'hook', lane: { session: 's1', ...lane }, kind, data, ...extra,
});
const main = { id: 's:s1', role: 'main' };
const worker = { id: 's:s1/a:w', agent: 'w', agentType: 'worker', role: 'worker', model: 'sonnet' };
const helper = { id: 's:s1/a:h', agent: 'h', agentType: 'claude', role: 'claude' };

const events = [
  ev(worker, 'tool', { name: 'Task', ok: true, spawn: { agentType: 'claude' } }),
  ev(helper, 'tool', { name: 'Read', ok: true }),
];
let infos = laneInfos(events);
assert.equal(infos.get(helper.id).role, 'worker');
assert.equal(infos.get(helper.id).model, 'sonnet');
console.log('  ok helper takes the spawning worker');

infos = laneInfos([ev(main, 'tool', { name: 'Read', ok: true, }), events[1]]);
assert.equal(infos.get(helper.id).role, 'main');
console.log('  ok no spawn match falls to the main lane');

infos = laneInfos(events);
assert.equal(infos.get(worker.id).role, 'worker');
console.log('  ok real roles unchanged');
