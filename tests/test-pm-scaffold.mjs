// The m48 scaffold: each planned file has an owner, a barrel line and (for state) a name.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const map = JSON.parse(fs.readFileSync(path.join(root, 'docs/architecture/module-map.json'), 'utf8'));

const PLANNED = {
  state: ['caller', 'critical-list'],
  plan: ['questions'],
  governance: ['plan-agreement', 'source-ref', 'approval-types', 'approval-matrix',
    'decide-checks', 'drift-budget', 'canaries', 'pm-review'],
  guards: ['grants', 'hooks/delegation-guard'],
  insights: ['scorecard/pm-score'],
};

function owns(module, file) {
  return map.modules[module].owns.some((g) => g === file || (g.endsWith('/**') && file.startsWith(g.slice(0, -2))));
}

for (const [module, names] of Object.entries(PLANNED)) {
  const barrel = fs.readFileSync(path.join(root, `src/modules/${module}/index.ts`), 'utf8');
  for (const name of names) {
    const file = `src/core/${name}.ts`;
    assert.ok(owns(module, file), `owner of ${file} is ${module}`);
    assert.ok(fs.existsSync(path.join(root, file)), `${file} exists`);
    assert.ok(barrel.includes(`'../../core/${name}.js'`), `${module} barrel re-exports ${name}`);
  }
}

const { STATE_NAMES, statePath } = await import('../dist/modules/state/index.js');
const loc = { stateDir: '/s', settingsDir: '/t' };
assert.equal(path.basename(statePath(loc, 'canaries')), 'canaries.json');
assert.equal(path.basename(statePath(loc, 'cards')), 'cards.json');
assert.equal(STATE_NAMES.canaries.root, 'settings');
assert.equal(STATE_NAMES.cards.root, 'state');
console.log('pm scaffold ok');
