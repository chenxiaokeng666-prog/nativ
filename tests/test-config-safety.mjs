import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = pathToFileURL(path.join(repoRoot, 'dist', 'core', 'config-safety.js')).href;
const { checkConfigSafety } = await import(mod);

const run = (scopes, enforcement = 'block', prototype = false) =>
  checkConfigSafety({ scopes, enforcement, prototype });
const scope = (name, settings) => ({ scope: name, settings });

// Clean settings produce nothing.
assert.deepEqual(run([scope('user', null), scope('project', {})]), []);
assert.deepEqual(run([scope('user', { permissions: { allow: ['Bash(git status)', 'Read'] } })]), []);

// Every broad entry is a risk, tagged with its scope.
for (const entry of ['Bash', 'Bash(*)', 'Bash(* *)', 'Write', 'Edit', 'Write(**)', 'Edit(**)', 'mcp__*']) {
  const found = run([scope('project', { permissions: { allow: [entry] } })]);
  assert.equal(found.length, 1, entry);
  assert.equal(found[0].id, 'broad-allow');
  assert.equal(found[0].severity, 'risk');
  assert.ok(found[0].message.includes('project'));
  assert.ok(found[0].fix.length > 0);
}

// Bypass mode.
const bypass = run([scope('local', { permissions: { defaultMode: 'bypassPermissions' } })]);
assert.equal(bypass.length, 1);
assert.equal(bypass[0].id, 'bypass-permissions');
assert.equal(bypass[0].severity, 'risk');

// Malformed settings are ignored.
assert.deepEqual(run([scope('user', { permissions: { allow: 'Bash' } }), scope('x', [1])]), []);

// Enforcement levels.
assert.equal(run([], 'off')[0].id, 'enforcement-off');
assert.equal(run([], 'off')[0].severity, 'risk');
assert.equal(run([], 'warn', false)[0].severity, 'warn');
assert.deepEqual(run([], 'warn', true), []);
assert.deepEqual(run([], 'block', false), []);

// Findings from several scopes add up.
const many = run([
  scope('user', { permissions: { allow: ['Bash'], defaultMode: 'bypassPermissions' } }),
  scope('project', { permissions: { allow: ['Edit'] } }),
], 'off');
assert.equal(many.length, 4);

console.log('config-safety tests passed');
