import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PARTS, PART_IDS, enabledParts, isPartEnabled } from '../src/modules/settings/parts.ts';
import { parseSettings } from '../src/modules/settings/index.ts';

assert.deepEqual(PARTS.map((p) => p.id), [...PART_IDS]);
assert.ok(!PART_IDS.includes('core'));
assert.ok(PART_IDS.includes('evals'));

const map = JSON.parse(fs.readFileSync('docs/architecture/module-map.json', 'utf8')).modules;
for (const part of PARTS) {
  for (const name of part.modules) assert.ok(map[name], `${part.id}: unknown module ${name}`);
}

assert.deepEqual(parseSettings({}).parts, [...PART_IDS]);
assert.deepEqual(parseSettings({ parts: [] }).parts, []);
assert.deepEqual(parseSettings({ parts: ['db', 'db'] }).parts, ['db']);
assert.throws(() => parseSettings({ parts: ['core'] }), /Setting parts/);
assert.throws(() => parseSettings({ parts: 'db' }), /Setting parts/);

assert.deepEqual(enabledParts(undefined), [...PART_IDS]);
assert.equal(isPartEnabled([], 'db'), false);
assert.equal(isPartEnabled(['db'], 'db'), true);
console.log('parts ok');
