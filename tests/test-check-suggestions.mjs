// Check suggestions for task quick and the shared helpers, on temp project folders.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runTaskQuick } from '../dist/commands/task/task-quick.js';
import { packSuggestions, splitFiles } from '../dist/commands/task/task-add.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'check-suggest-'));
const project = (name, pkg) => {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'package.json'), pkg);
  return dir;
};

function capture(fn) {
  const errors = [];
  const original = console.error;
  console.error = (...a) => errors.push(a.join(' '));
  return fn().then(
    (value) => { console.error = original; return { value, errors }; },
    (err) => { console.error = original; throw err; },
  );
}

try {
  assert.deepEqual(splitFiles('a.ts, b.ts,'), ['a.ts', 'b.ts']);
  assert.deepEqual(splitFiles(['x']), ['x']);

  const ts = project('ts', JSON.stringify({
    devDependencies: { typescript: '5' }, scripts: { build: 'tsc' },
  }));
  fs.writeFileSync(path.join(ts, 'tsconfig.json'), '{}');
  const found =packSuggestions(ts, ['src/a.ts']);
  assert.ok(found.some((s) => s.command === 'npx tsc --noEmit'));

  process.exitCode = undefined;
  const refused = await capture(() => runTaskQuick('goal', ts, { files: 'src/a.ts' }));
  assert.equal(refused.value, null);
  assert.equal(process.exitCode, 1);
  process.exitCode = undefined;
  const text = refused.errors.join('\n');
  assert.match(text, /--check is required/);
  assert.match(text, /--check "npx tsc --noEmit"/);

  const broken = project('broken', '{ not json');
  const warned = await capture(async () => packSuggestions(broken, []));
  assert.deepEqual(warned.value, []);
  assert.match(warned.errors.join('\n'), /Invalid JSON in .*package\.json/);
  console.log('test-check-suggestions: ok');
} finally {
  process.exitCode = undefined;
  fs.rmSync(tmp, { recursive: true, force: true });
}
