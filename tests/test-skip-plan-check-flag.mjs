// Checks the built program registers --skip-plan-check on task add and task start.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createProgram } from '../dist/index.js';

const task = createProgram().commands.find((c) => c.name() === 'task');
assert.ok(task, 'missing task command');

function subcommand(name) {
  const sub = task.commands.find((c) => c.name() === name);
  assert.ok(sub, `missing task ${name}`);
  return sub;
}

function hasSkipOption(sub) {
  return sub.options.some((o) => o.long === '--skip-plan-check');
}

assert.ok(hasSkipOption(subcommand('add')), 'task add declares the option');
assert.ok(hasSkipOption(subcommand('start')), 'task start declares the option');

const registry = readFileSync(new URL('../src/commands/registry/task.ts', import.meta.url), 'utf8');
assert.match(registry, /skipPlanCheck:\s*\(o as any\)\.skipPlanCheck/, 'task start passes it through');
console.log('skip-plan-check flag ok');
