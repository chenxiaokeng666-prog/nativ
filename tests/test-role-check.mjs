import assert from 'node:assert/strict';
import { checkRoleModels } from '../dist/core/settings/role-check.js';
import { ROLES, SETTINGS_DEFAULTS } from '../dist/core/settings/schema.js';

const settings = structuredClone(SETTINGS_DEFAULTS);
for (const role of ROLES) settings.roles[role] = { provider: 'codex-cli', model: 'm-ok', effort: null };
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
// A role with no model on a locked provider still gets an issue, without a model name.
const noModel = structuredClone(settings);
noModel.roles.worker = { provider: 'claude-cli', model: null, effort: null };
const noModelIssues = checkRoleModels(noModel, { 'claude-cli': acc('signed-out') }, {});
assert.equal(noModelIssues.length, 1);
assert.equal(
  noModelIssues[0].message,
  "The worker can't run: nativ found no Claude subscription or API key on this machine, "
    + "so the worker can't run on it.",
);

// Expired and not-installed have their own wording.
const expired = checkRoleModels(settings, { 'claude-cli': acc('expired') }, {});
assert.equal(
  expired[0].message,
  "You can't use m-locked. Your Claude sign-in expired, so the worker can't run on it.",
);
const missing = checkRoleModels(settings, { 'claude-cli': acc('not-installed') }, {});
assert.equal(
  missing[0].message,
  "You can't use m-locked. The Claude CLI isn't installed on this machine, "
    + "so the worker can't run on it.",
);
console.log('role-check ok');
