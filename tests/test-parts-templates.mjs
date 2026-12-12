import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runParts } from '../src/commands/parts.ts';

function listFiles(dir, base = dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? listFiles(p, base) : [path.relative(base, p).split(path.sep).join('/')];
  });
}

function fresh() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-part-tpl-'));
  fs.mkdirSync(path.join(dir, '.ai'));
  return dir;
}

function turnOn(dir, part) {
  runParts('off', part, dir);
  runParts('on', part, dir);
  return listFiles(dir).filter((f) => !f.startsWith('.nativ/'));
}

const log = console.log;
console.log = () => {};
const dirs = [];
try {
  const expected = {
    contracts: ['.ai/api_contracts.json', '.ai/db_schema.json'],
    roles: [
      '.ai/subagents/architect.md', '.ai/subagents/backend.md', '.ai/subagents/database.md',
      '.ai/subagents/documenter.md', '.ai/subagents/frontend.md', '.ai/subagents/qa-tester.md',
    ],
  };
  for (const [part, files] of Object.entries(expected)) {
    const dir = fresh();
    dirs.push(dir);
    assert.deepEqual(turnOn(dir, part).sort(), files);
    const first = path.join(dir, files[0]);
    fs.writeFileSync(first, 'mine');
    turnOn(dir, part);
    assert.equal(fs.readFileSync(first, 'utf8'), 'mine');
  }
  const design = fresh();
  dirs.push(design);
  const made = turnOn(design, 'design');
  assert.ok(made.includes('.ai/ui_specs.md'));
  assert.ok(made.every((f) => f.startsWith('.ai/')));
  fs.writeFileSync(path.join(design, '.ai/ui_specs.md'), 'mine');
  turnOn(design, 'design');
  assert.equal(fs.readFileSync(path.join(design, '.ai/ui_specs.md'), 'utf8'), 'mine');
  for (const part of ['style', 'db', 'studio', 'queue', 'review', 'evals']) {
    const dir = fresh();
    dirs.push(dir);
    assert.deepEqual(turnOn(dir, part), [], part);
  }
  for (const d of dirs) {
    const all = listFiles(d);
    assert.ok(!all.some((f) => /code_style|CLAUDE|GEMINI|AGENTS|\.mcp|\.claude/.test(f)), all.join());
  }
} finally {
  console.log = log;
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
}
console.log('parts templates ok');
