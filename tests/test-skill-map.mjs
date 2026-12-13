import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

console.log('--- Starting Skill Map Tests ---');

const { mapSkill, unmapSkill, readSkillMap, matchSkillMap } = await import('../dist/core/skills/skill-map.js');
const { resolveState, statePath } = await import('../dist/modules/state/index.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-skillmap-'));

try {
  fs.mkdirSync(path.join(tmp, '.ai'), { recursive: true });
  assert.deepEqual(readSkillMap(tmp), [], 'missing map reads as empty');

  mapSkill(tmp, { skill: 'ui', files: ['src/ui/**'] });
  mapSkill(tmp, { skill: 'db', files: ['src/db/'], role: 'database' });
  assert.equal(readSkillMap(tmp).length, 2);

  mapSkill(tmp, { skill: 'ui', files: ['src/web/**'] });
  const map = readSkillMap(tmp);
  assert.equal(map.length, 2, 'same skill and role replaces');
  assert.deepEqual(map.find((e) => e.skill === 'ui').files, ['src/web/**']);

  assert.deepEqual(matchSkillMap(map, ['src/web/a.tsx']), [{ skill: 'ui', glob: 'src/web/**' }]);
  assert.deepEqual(matchSkillMap(map, ['src/db/x.sql']), [], 'role rule needs the role');
  assert.deepEqual(matchSkillMap(map, ['src/db/x.sql'], 'database'), [{ skill: 'db', glob: 'src/db/' }]);
  assert.deepEqual(matchSkillMap(map, ['other.txt']), []);

  assert.throws(() => mapSkill(tmp, { skill: 'x', files: [] }), /glob/);
  assert.equal(unmapSkill(tmp, 'ui'), 1);
  assert.equal(unmapSkill(tmp, 'ui'), 0);
  assert.equal(readSkillMap(tmp).length, 1);
  assert.deepEqual(matchSkillMap(readSkillMap(tmp), ['src/'], 'database'), [{ skill: 'db', glob: 'src/db/' }], 'wide target');
  const mf = statePath(resolveState(tmp), 'skillMap');
  fs.writeFileSync(mf, JSON.stringify([{ skill: 'ok', files: ['a'] }, { skill: '', files: ['a'] }]));
  assert.throws(() => readSkillMap(tmp), /entry 1/);
  fs.writeFileSync(mf, JSON.stringify([{ skill: 'x', files: [1] }]));
  assert.throws(() => readSkillMap(tmp), /entry 0/);
  console.log('skill map ok');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
