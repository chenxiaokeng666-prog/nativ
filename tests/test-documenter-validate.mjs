import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runValidate } from '../dist/commands/validate.js';
import { getRoleGuide, getRecommendedContractSlice } from '../dist/commands/task/task-common.js';

console.log('--- Starting Documenter Validate Tests ---');

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// Role guide and contract slice for the documenter role (state resolves from the cwd).
const stateRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-doc-guide-'));
fs.mkdirSync(path.join(stateRoot, '.ai'));
process.chdir(stateRoot);
assert.equal(getRoleGuide('documenter'), '.ai/subagents/documenter.md');
assert.ok(fs.existsSync(path.join(root, 'templates/dot-ai/subagents/documenter.md')));
assert.match(getRecommendedContractSlice('documenter'), /target files/);

// Runs validate on a temp plan and returns the printed lines and the exit code.
function validatePlan(targetFiles) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-doc-validate-'));
  fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
  const plan = {
    milestones: [{
      id: 'm1',
      tasks: [{ id: 'task-1', assignedSubagent: 'documenter', targetFiles, status: 'pending' }],
    }],
  };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan));
  const lines = [];
  const original = console.log;
  const savedExit = process.exitCode;
  console.log = (...args) => lines.push(args.join(' '));
  try {
    process.exitCode = 0;
    runValidate(dir);
    return { lines, exitCode: process.exitCode };
  } finally {
    console.log = original;
    process.exitCode = savedExit;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const bad = validatePlan(['README.md', 'src/app.ts']);
assert.ok(bad.lines.some((l) => /Documenter task task-1 targets a non-doc path: src\/app\.ts/.test(l)));
assert.ok(!bad.lines.some((l) => /README\.md/.test(l) && /non-doc/.test(l)));

const good = validatePlan(['README.md', 'docs/guide.md']);
assert.ok(!good.lines.some((l) => /non-doc path/.test(l)));

console.log('Documenter validate tests passed');
