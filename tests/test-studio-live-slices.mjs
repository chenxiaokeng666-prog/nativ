import assert from 'node:assert/strict';
import vm from 'node:vm';
import { modelScript } from '../src/server/studio-ui/shell/model.ts';
import { pipelineStateScript } from '../src/server/studio-ui/shell/pipeline-state.ts';
import { syncScript } from '../src/server/studio-ui/shell/sync.ts';

// Run with `npx tsx tests/test-studio-live-slices.mjs`.
console.log('--- Studio live slices and the active milestone ---');

const plain = (v) => JSON.parse(JSON.stringify(v));
assert.ok(/agents: '\/api\/pipeline\/agents'/.test(pipelineStateScript));
assert.ok(/attention: '\/api\/pipeline\/attention'/.test(pipelineStateScript));
for (const name of ['attention_change', 'inbox_change', 'settings_change', 'provider_change']) {
  assert.ok(syncScript.includes(`'${name}'`), name);
}

// Active milestone: model.ts is the only place that picks it.
const mctx = vm.createContext({ Studio: { now: () => 0, state: { milestoneId: null } } });
const build = vm.runInContext(`${modelScript}; buildModel`, mctx);
const t = (id, status) => ({ id, status, dependencies: [], targetFiles: [] });
const plan = [
  { id: 'm1', tasks: [t('a', 'completed'), t('b', 'dropped')] },
  { id: 'm2', tasks: [t('c', 'completed'), t('d', 'pending')] },
  { id: 'm3', tasks: [t('e', 'pending')] },
];
let model = build({ milestones: plan });
assert.equal(model.activeMilestoneId, 'm2');
const withStatus = (id) => build({ milestones: plan, status: { activeMilestoneId: id, styleDecisions: [] } });
assert.equal(withStatus('m3').activeMilestoneId, 'm3');
assert.equal(withStatus('gone').activeMilestoneId, 'm2');
const S = mctx.Studio;
assert.equal(S.activeMilestone(model).id, 'm2');

// The choice follows a late status and a changed milestone, but not the owner's pick.
S.setModel(model);
assert.equal(S.state.milestoneId, 'm2');
S.setModel(withStatus('m3'));
assert.equal(S.state.milestoneId, 'm3');
S.state.milestoneId = 'm1';
S.setModel(withStatus('m2'));
assert.equal(S.state.milestoneId, 'm1');
assert.equal(S.activeMilestone(S.model).id, 'm2');

// Slices: fetched one provider at a time; busy streams refetch at most every 2 seconds.
const fetched = [];
let now = 10000;
const timers = [];
const pctx = vm.createContext({
  window: {}, Studio: {}, $: () => null, Promise, JSON, encodeURIComponent,
  Date: { now: () => now }, setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
  clearTimeout() {}, console,
});
vm.runInContext(pipelineStateScript, pctx);
Object.assign(pctx, { __log: fetched });
vm.runInContext('fetchLive = function () { __log.push("agents,attention"); };', pctx);
const refetch = vm.runInContext('refetchLiveSlices', pctx);
refetch();
assert.deepEqual(fetched, ['agents,attention']);
now += 500;
refetch();
refetch();
assert.equal(fetched.length, 1);
assert.equal(timers.length, 1);
assert.equal(timers[0].ms, 1500);
now += 1500;
timers[0].fn();
assert.equal(fetched.length, 2);

// One provider failing or hanging leaves the others filled.
const asked = [];
pctx.api = (path) => {
  asked.push(path);
  const id = decodeURIComponent(path.split('=')[1]);
  if (id === 'claude-cli') return Promise.reject(new Error('boom'));
  return Promise.resolve({ providers: [{ id, label: id, models: [] }] });
};
pctx.refreshUi = () => {};
await vm.runInContext('fetchProviders()', pctx);
const pipe = plain(vm.runInContext('pipe', pctx));
assert.equal(asked.length, 7);
assert.equal(pipe.providers.length, 6);
assert.equal(pipe.providerErrors['claude-cli'], 'boom');
assert.equal(pipe.loaded.providers, true);
assert.ok(/did not answer/.test(pipe.errors.providers));
console.log('ok');
