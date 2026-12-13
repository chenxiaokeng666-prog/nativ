// Module split: every old export still resolves from its original module.
import assert from 'node:assert/strict';
import * as enforcement from '../dist/core/enforcement.js';
import * as roles from '../dist/core/enforcement-roles.js';
import * as changes from '../dist/core/plan-changes.js';
import * as edit from '../dist/core/plan-edit.js';

const fromEnforcement = [
  'checkWrite', 'evaluateHookPayload', 'extractWritePath', 'addTaskUnlock', 'removeTaskUnlock',
  'isTaskUnlocked', 'loadEnforcementMode', 'loadSafePeripherals', 'matchesTarget', 'parseJsonLoose',
  'toProjectRelative', 'isSecretPath', 'isProtectedContractPath', 'isNativSettingsPath',
];
for (const name of fromEnforcement) assert.equal(typeof enforcement[name], 'function', name);
for (const name of ['evaluateHookPayload', 'extractWritePath', 'addTaskUnlock', 'isTaskUnlocked']) {
  assert.equal(enforcement[name], roles[name], name);
}

assert.equal(typeof changes.editPlanDirect, 'function');
assert.equal(changes.editPlanDirect, edit.editPlanDirect);
for (const name of ['proposePlanChange', 'decidePlanChange', 'listPlanChanges', 'checkPlanChange']) {
  assert.equal(typeof changes[name], 'function', name);
}

console.log('module split ok');
