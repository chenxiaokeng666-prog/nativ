import assert from 'node:assert/strict';
import { taskSizeWarning } from '../src/commands/task/task-add.ts';

console.log('--- Starting Task Size Warning Tests ---');

assert.equal(taskSizeWarning(['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts']), null);
assert.equal(taskSizeWarning([]), null);

const many = taskSizeWarning(['a', 'b', 'c', 'd', 'e', 'f']);
assert.match(many, /6 target files/);
assert.match(many, /split/i);

for (const glob of ['src/**/*.ts', 'src/*', '*']) {
  const warning = taskSizeWarning([glob]);
  assert.ok(warning.includes(glob), glob);
  assert.match(warning, /split/i);
}
assert.equal(taskSizeWarning(['src/deep/dir/*']), null);

console.log('--- Task Size Warning Tests Passed ---');
