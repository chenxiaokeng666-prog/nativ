// Native runs take model and effort from the role or the provider, never from a named default.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveNativeThinking, normalizeModel } from '../dist/runner/native-engine.js';
import { resolveModelEfforts } from '../dist/core/prices.js';
import * as types from '../dist/runner/types.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
assert.equal(types.DEFAULT_NATIVE_MODEL, undefined);
assert.equal(types.DEFAULT_NATIVE_EFFORT, undefined);

const all = ['low', 'medium', 'high', 'xhigh', 'max'];
assert.equal(resolveNativeThinking(null, all, 'high').effort, 'high', 'the role effort applies');
assert.equal(resolveNativeThinking(null, all, null).effort, null, 'no role effort means none');
assert.equal(resolveNativeThinking(32000, ['low', 'medium']).effort, 'medium', 'capped to supported');
assert.equal(resolveNativeThinking(8000, ['max']).effort, 'max', 'falls to the lowest supported');
assert.deepEqual(resolveNativeThinking(0, null), { budget: 0, effort: null, budgetTokens: null });
assert.equal(resolveNativeThinking(100, null).budgetTokens, 1024);

// An unlisted current model gets its levels from the rules; a legacy one takes no effort.
const current = resolveModelEfforts('claude-opus-5-5', root);
assert.equal(resolveNativeThinking(null, current, 'high').effort, 'high', 'role effort is sent');
const legacy = resolveModelEfforts('claude-haiku-4-5', root);
assert.equal(legacy, null);
assert.deepEqual(resolveNativeThinking(null, legacy, 'high'), { budget: null, effort: null, budgetTokens: null });

for (const bad of ['rm -rf /', 5]) {
  assert.throws(() => normalizeModel(bad), /a model ID from your provider/);
}
for (const file of ['src/runner/types.ts', 'src/runner/native-engine.ts', 'src/server/routes/task-routes.ts', 'src/runner/agent-supervisor.ts']) {
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  assert.ok(!/claude-(opus|sonnet|haiku|3)/.test(text), `${file} names no claude model`);
}
console.log('✔ Native defaults come from the role, not a model name.');
