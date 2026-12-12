import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

for (const k of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY',
  'NATIV_ANTHROPIC_API_KEY', 'NATIV_OPENAI_API_KEY', 'NATIV_GEMINI_API_KEY']) delete process.env[k];
process.env.NATIV_PROVIDER_CHILD = '1';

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
// Real run into the git-ignored plugin/ (shipped data is read from ../../data of the bundle)
const out = path.join(root, 'plugin');
{
  const build = spawnSync(process.execPath, ['scripts/bundle-plugin.mjs'], { encoding: 'utf8' });
  assert.equal(build.status, 0, `bundle script exits 0: ${build.stderr}`);
  const bundle = path.join(out, 'bin', 'nativ.mjs');
  assert.ok(fs.existsSync(bundle), 'bundle file exists');
  const run = spawnSync(process.execPath, [bundle, '--version'], { encoding: 'utf8', env: process.env });
  assert.equal(run.status, 0, `bundled CLI exits 0: ${run.stderr}`);
  assert.ok(run.stdout.includes(pkg.version), 'bundled CLI prints the package version');
}
console.log('Plugin bundle tests passed');
