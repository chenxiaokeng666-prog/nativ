import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { executeVerification } from '../dist/core/verifier.js';
import { attemptFacts } from '../dist/core/activity/attempt-facts.js';
import { CircuitBreaker } from '../dist/governor/index.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-facts-'));
const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' });
git('init', '-q');
git('config', 'user.email', 't@t.t');
git('config', 'user.name', 't');
fs.mkdirSync(path.join(dir, '.ai'));
fs.writeFileSync(path.join(dir, '.gitignore'), '.ai/\n.nativ/\n');
fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
git('add', '.');
git('commit', '-qm', 'base');
const base = git('rev-parse', 'HEAD').trim();
CircuitBreaker.recordBaseline(dir, 't1', base);

// Causes
const slow = await executeVerification('node -e "setTimeout(()=>{},5000)"', dir, 300);
assert.equal(slow.cause, 'timeout');
const nowhere = await executeVerification('true', path.join(dir, 'missing-dir'), 5000);
assert.equal(nowhere.cause, 'spawn');
const plain = await executeVerification('node -e "process.exit(1)"', dir, 5000);
assert.equal(plain.cause, undefined);

// Facts
fs.writeFileSync(path.join(dir, 'a.txt'), 'one\ntwo\n');
const first = await attemptFacts(dir, 't1');
const again = await attemptFacts(dir, 't1');
assert.equal(first.filesHash, again.filesHash);
const numstat = git('diff', '--numstat', base).trim().split('\t');
assert.equal(first.lines, Number(numstat[0]) + Number(numstat[1]));
fs.writeFileSync(path.join(dir, 'a.txt'), 'one\ntwx\n');
const changed = await attemptFacts(dir, 't1');
assert.notEqual(changed.filesHash, first.filesHash);

// No content in facts
fs.writeFileSync(path.join(dir, 'b.txt'), 'FAKE-SECRET-123\n');
const secret = await attemptFacts(dir, 't1');
assert.ok(!JSON.stringify(secret).includes('FAKE-SECRET'));
assert.deepEqual(Object.keys(secret).sort(), ['filesHash', 'lines']);

fs.rmSync(dir, { recursive: true, force: true });
console.log('attempt facts tests passed');
