import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

console.log('--- Starting Plugin Bundle Tests ---');

const root = path.resolve('.');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const script = read('scripts/bundle-plugin.mjs');
const pkg = JSON.parse(read('package.json'));
const ignore = read('.gitignore').split('\n');

assert.ok(script.includes("import('esbuild')"), 'script uses esbuild');
assert.ok(script.includes("format: 'esm'"), 'script builds ESM');
assert.ok(script.includes('nativ.mjs'), 'script writes plugin/bin/nativ.mjs');
for (const dir of ['templates', 'data', 'packs']) {
  assert.ok(script.includes(`'${dir}'`), `script copies ${dir}`);
}
for (const driver of ['mysql2', 'pg', 'mongodb', '@google-cloud/firestore']) {
  assert.ok(script.includes(`'${driver}'`), `${driver} is external`);
}
assert.equal(pkg.scripts['bundle-plugin'], 'node scripts/bundle-plugin.mjs');

const managedStart = ignore.indexOf('# >>> nativ (managed) >>>');
const managedEnd = ignore.indexOf('# <<< nativ (managed) <<<');
for (const entry of ['/plugin/bin/', '/plugin/templates/', '/plugin/data/', '/plugin/packs/']) {
  const at = ignore.indexOf(entry);
  assert.ok(at !== -1, `${entry} is git-ignored`);
  assert.ok(at < managedStart || at > managedEnd, `${entry} is outside the managed block`);
}
console.log('Plugin bundle tests passed');
