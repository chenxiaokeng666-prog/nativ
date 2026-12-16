import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runDbStatus } from '../src/commands/registry.ts';
import { loadSettings } from '../src/modules/settings/index.ts';
import { toolPartError, partOffMessage } from '../src/modules/settings/parts.ts';
import { projectConfigPath } from '../src/modules/settings/settings-write.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'part-gate-'));
assert.equal(toolPartError(loadSettings(root).parts, 'db_status'), null);

const file = projectConfigPath(root);
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify({ parts: ['queue'] }));
assert.equal(toolPartError(loadSettings(root).parts, 'db_status'), partOffMessage('db'));
assert.match(partOffMessage('db'), /The db part is off for this project\. Turn it on: nativ parts on db/);
assert.equal(toolPartError(loadSettings(root).parts, 'queue_status'), null);
assert.equal(toolPartError(loadSettings(root).parts, 'task_next'), null);

const realExit = process.exit;
const realError = console.error;
let exitCode;
let printed = '';
process.exit = (code) => { exitCode = code; throw new Error('exit'); };
console.error = (text) => { printed += text; };
try {
  await runDbStatus(root);
} catch {
  // process.exit is stubbed to throw
} finally {
  process.exit = realExit;
  console.error = realError;
}
assert.equal(exitCode, 1);
assert.equal(printed, partOffMessage('db'));
fs.rmSync(root, { recursive: true, force: true });
console.log('part gate ok');
