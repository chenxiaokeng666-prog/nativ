// Module entries export the task lifecycle helpers, the same ones the core files define.
import assert from 'node:assert/strict';
import * as state from '../dist/modules/state/index.js';
import * as governance from '../dist/modules/governance/index.js';
import * as gate from '../dist/modules/gate/index.js';
import * as identity from '../dist/core/identity.js';
import * as gitHead from '../dist/core/git-head.js';
import * as attempts from '../dist/core/attempts.js';
import * as planChanges from '../dist/core/plan-changes.js';
import * as archive from '../dist/core/milestone-archive.js';
import * as govStore from '../dist/governor/store.js';

const expected = [
  [state, identity, 'resolvePerson', 'function'],
  [state, gitHead, 'resolveGitHead', 'function'],
  [governance, attempts, 'recordGateResult', 'function'],
  [governance, attempts, 'humanOnlyRelease', 'function'],
  [governance, attempts, 'resetAttempts', 'function'],
  [governance, attempts, 'MAX_GATE_ATTEMPTS', 'number'],
  [governance, planChanges, 'checkPlanChange', 'function'],
  [governance, planChanges, 'isRefusal', 'function'],
  [governance, planChanges, 'proposePlanChange', 'function'],
  [governance, govStore, 'closeEscalationsForTask', 'function'],
  [gate, archive, 'withArchivedAsDone', 'function'],
  [gate, archive, 'archivedTaskIds', 'function'],
];

for (const [entry, source, name, kind] of expected) {
  assert.equal(typeof entry[name], kind, `${name} should be a ${kind}`);
  assert.equal(entry[name], source[name], `${name} should be the source export`);
}
console.log('entry exports ok');
