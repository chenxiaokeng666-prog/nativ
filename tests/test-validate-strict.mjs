// validate --strict lists plan check findings per open task; plain validate ignores them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { runValidate } from '../src/commands/validate.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-validate-strict-'));

function write(rel, text) {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text);
}

const task = (id, status, verificationCommand) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: [],
  status, verificationCommand, notes: '',
});

function setup(tasks) {
  for (const f of ['context.md', 'ui_specs.md']) write(`.ai/${f}`, '# x\n');
  for (const f of ['db_schema.json', 'api_contracts.json']) write(`.ai/${f}`, '{}');
  for (const f of ['database', 'backend', 'frontend', 'qa-tester', 'architect', 'documenter']) write(`.ai/subagents/${f}.md`, '# x\n');
  write('.ai/master_plan.json', JSON.stringify({
    version: '1', projectName: 'p', lastUpdated: '', overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'm1', status: 'in_progress', tasks }],
  }));
  spawnSync('git', ['init', '-q'], { cwd: root });
}

// Runs validate quietly; returns the exit code and the printed text.
async function run(options) {
  const log = console.log;
  const lines = [];
  console.log = (...a) => lines.push(a.join(' '));
  process.exitCode = 0;
  try {
    await runValidate(root, options);
  } finally {
    console.log = log;
  }
  const code = process.exitCode;
  process.exitCode = 0;
  return { code, text: lines.join('\n') };
}

try {
  setup([
    task('t1', 'pending', 'node tests/test-nope.mjs'),
    task('t2', 'completed', 'node tests/test-done.mjs'),
  ]);
  const plain = await run({});
  assert.equal(plain.code, 0);
  assert.ok(!plain.text.includes('verify-test-scope'));

  const strict = await run({ strict: true });
  assert.equal(strict.code, 1);
  assert.ok(strict.text.includes('t1 [verify-test-scope]'));
  assert.ok(!strict.text.includes('t2 ['));

  setup([task('t1', 'pending', 'true')]);
  const clean = await run({ strict: true });
  assert.equal(clean.code, 0);
  console.log('validate-strict: 3 passed');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
