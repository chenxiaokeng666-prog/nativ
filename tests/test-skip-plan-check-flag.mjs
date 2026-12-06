// Checks src/index.ts registers --skip-plan-check on task add and task start.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const source = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');

function commandBlock(header) {
  const start = source.indexOf(header);
  assert.ok(start >= 0, `missing ${header}`);
  const end = source.indexOf('\n  task\n', start);
  return source.slice(start, end);
}

const add = commandBlock(".command('add <title> [targetDir]')");
const start = commandBlock(".command('start <taskId> [targetDir]')");

assert.match(add, /--skip-plan-check/, 'task add declares the option');
assert.match(start, /--skip-plan-check/, 'task start declares the option');
assert.match(start, /skipPlanCheck:\s*options\.skipPlanCheck/, 'task start passes it through');
console.log('skip-plan-check flag ok');
