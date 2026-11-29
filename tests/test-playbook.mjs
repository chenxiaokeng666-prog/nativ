// The project manager playbook names every role and the new plan verbs, and stays small.
import assert from 'node:assert/strict';
import { PM_PLAYBOOK } from '../dist/core/setup/pm-playbook.js';

for (const role of ['explorer', 'researcher', 'architect', 'worker', 'verifier', 'documenter']) {
  assert.ok(PM_PLAYBOOK.includes(`\`${role}\``), `names ${role}`);
}
for (const text of ['nativ plan edit', 'nativ review', 'nativ plan propose', 'nativ escalation resolve']) {
  assert.ok(PM_PLAYBOOK.includes(text), `names ${text}`);
}
assert.ok(!PM_PLAYBOOK.includes('plan approve'), 'no plan approve');
assert.ok(PM_PLAYBOOK.includes('## Talking to the human'), 'keeps the human section');
assert.ok(PM_PLAYBOOK.includes('suggest `/clear`'), 'suggests /clear after an archive');
assert.ok(PM_PLAYBOOK.includes('nativ queue status'), 'names queue status');
assert.ok(PM_PLAYBOOK.includes('nativ queue start --detach'), 'names queue start');
assert.ok(Math.ceil(PM_PLAYBOOK.length / 4) <= 1500, 'playbook within budget');
console.log('✔ playbook holds');
