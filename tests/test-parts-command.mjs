import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runParts } from '../src/commands/parts.ts';
import { loadSettings } from '../src/modules/settings/index.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-parts-'));
const log = console.log;
console.log = () => {};
try {
  assert.equal(runParts('list', undefined, dir).off.length, 0);
  const off = runParts('off', 'evals', dir);
  assert.deepEqual(off.off, ['evals']);
  assert.ok(!loadSettings(dir).parts.includes('evals'));
  const on = runParts('on', 'evals', dir);
  assert.equal(on.off.length, 0);
  console.error = () => {};
  runParts('off', 'core', dir);
  assert.equal(process.exitCode, 1);
  process.exitCode = 0;
  assert.equal(runParts('list', undefined, dir).on.length, 9);
} finally {
  console.log = log;
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log('parts command ok');
