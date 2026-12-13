// A failing verify event carries error codes only; a passing one has none.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = (rel) => import(pathToFileURL(path.join(repo, 'dist', rel)).href);
const { emitVerifyEvent } = await dist('app/task-gate.js');
const { readEvents } = await dist('core/activity/event-log.js');

const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'nativ-vec-'));
try {
  fs.mkdirSync(path.join(dir, '.ai'));
  const base = { command: 'x', durationMs: 5 };
  const fail = {
    ...base, success: false, exitCode: 1,
    stdout: 'a.ts error TS2322 bad', stderr: 'ENOENT TS2322 secret text',
  };
  await emitVerifyEvent(dir, 'task-1', fail);
  await emitVerifyEvent(dir, 'task-2', { ...base, success: true, exitCode: 0, stdout: 'TS2322', stderr: '' });
  const verifies = readEvents(dir).events.filter((e) => e.kind === 'verify');
  const failed = verifies.find((e) => e.data.pass === false);
  const passed = verifies.find((e) => e.data.pass === true);
  assert.deepEqual(failed.data.codes, ['TS2322', 'ENOENT']);
  assert.equal(JSON.stringify(failed).includes('secret'), false, 'codes only');
  assert.equal('codes' in passed.data, false);
  console.log('verify event codes: ok');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
