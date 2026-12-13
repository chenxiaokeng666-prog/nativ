import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildScorecard } from '../src/app/scorecard.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-by-effort-'));
fs.mkdirSync(path.join(root, '.ai'));
const task = { id: 't1', title: 't1', targetFiles: [], status: 'completed' };
fs.writeFileSync(
  path.join(root, '.ai', 'master_plan.json'),
  JSON.stringify({ milestones: [{ id: 'm1', tasks: [task] }] }),
);

const result = buildScorecard(root, { by: 'effort' });
assert.ok(result.scorecard, 'effort is accepted');
assert.equal(result.scorecard.by, 'effort');
for (const group of result.scorecard.groups ?? []) {
  assert.ok('effort' in group.key, 'groups are keyed by effort');
}
assert.ok(buildScorecard(root, { by: 'x' }).error, 'unknown value is refused');
console.log('ok');
