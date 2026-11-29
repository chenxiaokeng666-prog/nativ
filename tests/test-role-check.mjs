import assert from 'node:assert/strict';
import { checkRoleModels } from '../dist/core/settings/role-check.js';
import { SETTINGS_DEFAULTS } from '../dist/core/settings/schema.js';

const settings = structuredClone(SETTINGS_DEFAULTS);
settings.roles.worker = { provider: 'claude-cli', model: 'm-locked', effort: null };
settings.roles.pm = { provider: 'codex-cli', model: 'm-ok', effort: null };
const acc = (state) => ({ state });
const access = { 'claude-cli': acc('signed-out'), 'codex-cli': acc('connected') };

const issues = checkRoleModels(settings, access, {});
assert.equal(issues.length, 1);
assert.equal(issues[0].role, 'worker');
assert.equal(
  issues[0].message,
  "You can't use m-locked. nativ found no Claude subscription or API key on this machine, "
    + "so the worker can't run on it.",
);
assert.deepEqual(issues[0].fallback, { provider: 'codex-cli', model: 'm-ok' });
assert.equal(issues[0].helpUrl, 'docs/provider-clis.md#claude-access');

// Unreachable is not locked.
assert.equal(checkRoleModels(settings, { ...access, 'claude-cli': acc('unreachable') }, {}).length, 0);

// Everything connected: no issue.
assert.equal(checkRoleModels(settings, { ...access, 'claude-cli': acc('connected') }, {}).length, 0);

// No role on a connected provider: first unlocked catalog model, else null.
const solo = structuredClone(SETTINGS_DEFAULTS);
solo.roles.worker = { provider: 'claude-cli', model: 'm-locked', effort: null };
const only = { 'claude-cli': acc('expired'), 'gemini-cli': acc('connected') };
const catalog = { 'gemini-cli': { models: [{ id: 'g1', locked: true }, { id: 'g2' }] } };
assert.deepEqual(checkRoleModels(solo, only, catalog)[0].fallback, { provider: 'gemini-cli', model: 'g2' });
assert.equal(checkRoleModels(solo, { 'claude-cli': acc('expired') }, {})[0].fallback, null);
console.log('role-check ok');
