import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  applyEncodingCheck, findNonUtf8, isInvalidUtf8,
} from '../dist/core/verifier/encoding-check.js';

console.log('--- Gate encoding check ---');

// Windows-1252 smart quote (0x93) is not valid UTF-8.
assert.equal(isInvalidUtf8(Buffer.from([0x61, 0x93, 0x62])), true);
assert.equal(isInvalidUtf8(Buffer.from('café', 'utf8')), false);
assert.equal(isInvalidUtf8(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('x')])), false);
assert.equal(isInvalidUtf8(Buffer.from([0x00, 0x93, 0xff])), false, 'NUL means binary');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-encoding-'));
const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
git('init', '-q');
fs.mkdirSync(path.join(dir, 'src'));
fs.writeFileSync(path.join(dir, 'src', 'good.ts'), 'export const a = "é";\n');
fs.writeFileSync(path.join(dir, 'src', 'bad.ts'), Buffer.from([0x2f, 0x2f, 0x20, 0x93, 0x0a]));
fs.writeFileSync(path.join(dir, 'src', 'logo.png'), Buffer.from([0x89, 0x93, 0xff]));
fs.writeFileSync(path.join(dir, 'other.txt'), Buffer.from([0x93]));

assert.deepEqual(findNonUtf8(dir, ['src/good.ts', 'src/bad.ts', 'src/logo.png']), ['src/bad.ts']);

const ok = () => ({ success: true, exitCode: 0, command: 'x', stdout: '', stderr: '', durationMs: 0 });
const task = (targetFiles) => ({
  id: 't1', title: 't', description: '', assignedSubagent: 'backend', dependencies: [],
  targetFiles, status: 'in_progress', verificationCommand: 'x',
});

const failed = applyEncodingCheck(ok(), dir, task(['src/bad.ts', 'src/good.ts', 'src/logo.png']));
assert.equal(failed.success, false);
assert.match(failed.error, /not valid UTF-8/);
assert.match(failed.error, /src\/bad\.ts/);
assert.doesNotMatch(failed.error, /other\.txt/);

const passed = applyEncodingCheck(ok(), dir, task(['src/good.ts', 'src/logo.png']));
assert.equal(passed.success, true, 'valid UTF-8 and binary files pass');

const folder = applyEncodingCheck(ok(), dir, task(['src/']));
assert.equal(folder.success, false, 'a target folder covers its files');

fs.rmSync(dir, { recursive: true, force: true });
console.log('Gate encoding check: all passed');
