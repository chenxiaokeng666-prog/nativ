import assert from 'node:assert/strict';
import { checkPluginHooks } from '../dist/core/config-safety-hooks.js';

console.log('--- Starting Config Safety Hooks Tests ---');

const good = {
  hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: 'node x hook check --cli claude' }] }] },
};
const ids = (input) => checkPluginHooks(input).map((f) => f.id);

assert.deepEqual(ids({ pluginHooks: good, settings: [] }), []);
assert.deepEqual(ids({ pluginHooks: good, settings: [{ enabledPlugins: { 'nativ@nativ': true } }] }), []);
assert.deepEqual(ids({ pluginHooks: null, settings: [] }), ['plugin-hooks-missing']);
assert.deepEqual(ids({ pluginHooks: { hooks: {} }, settings: [] }), ['plugin-hooks-missing']);
assert.deepEqual(ids({ pluginHooks: good, settings: [{ disableAllHooks: true }] }), ['plugin-hooks-disabled']);
assert.deepEqual(
  ids({ pluginHooks: good, settings: [{}, { enabledPlugins: { 'nativ@nativ': false } }] }),
  ['plugin-disabled'],
);

const all = checkPluginHooks({
  pluginHooks: null,
  settings: [{ disableAllHooks: true, enabledPlugins: { 'nativ@x': false } }],
});
assert.equal(all.length, 3);
for (const f of all) {
  assert.equal(f.severity, 'error');
  assert.ok(f.message && f.fix);
}

console.log('--- Config Safety Hooks Tests Passed ---');
