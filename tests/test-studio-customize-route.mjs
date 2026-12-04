import assert from 'node:assert/strict';
import vm from 'node:vm';
import { routerScript } from '../src/server/studio-ui/shell/router.ts';

// Run with `npx tsx tests/test-studio-customize-route.mjs`.
console.log('--- Studio shell: the Customize button opens the Customize screen ---');

const listeners = {};
const el = (id) => ({
  addEventListener: (type, fn) => { listeners[`${id}:${type}`] = fn; },
});
const went = [];
const ctx = vm.createContext({
  Studio: { order: [], pages: {}, state: {}, go: () => {}, resolveHash: () => 'home' },
  $: el,
  fmt: {},
  window: { addEventListener: () => {} },
  location: { hash: '' },
  document: {},
  setInterval: () => 0,
  pipe: { loaded: {} },
  api: {},
  postJson: () => {},
  toast: () => {},
});
vm.runInContext(routerScript, ctx, { filename: 'router.js' });
ctx.Studio.go = (view) => went.push(view);

const click = listeners['side-nav:click'];
assert.equal(typeof click, 'function', 'side-nav click handler is registered');
click({ target: { closest: (sel) => (sel === '[data-customize]' ? {} : null) } });
assert.deepEqual(went, ['customize']);

console.log('PASS');
