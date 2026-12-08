import assert from 'node:assert/strict';
import { buildPlaybook, PM_PLAYBOOK } from '../src/core/setup/pm-playbook.ts';

const names = ['queue', 'review', 'roles'];
const all = ['queue', 'review', 'roles'];
for (let mask = 0; mask < 8; mask++) {
  const parts = all.filter((_, i) => mask & (1 << i));
  const text = buildPlaybook(parts);
  const label = `parts=${parts.join(',') || 'none'}`;
  assert.ok(!/,,|, ,| ,|[^\n ]  +/.test(text.replace(/^ +/gm, '')), `bad punctuation or spacing: ${label}`);
  assert.ok(!/^\s*[-*]\s*$/m.test(text), `empty bullet: ${label}`);
}
assert.equal(buildPlaybook(all.concat(names.slice(3))), PM_PLAYBOOK);
assert.equal(buildPlaybook(), PM_PLAYBOOK);
console.log('ok');
