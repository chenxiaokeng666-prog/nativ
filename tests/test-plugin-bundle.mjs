import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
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
// plugin/bin may already exist from bundle-plugin; only changes made by this test count
const pluginBin = path.join(root, 'plugin', 'bin');
const snapshotBin = () => {
  if (!fs.existsSync(pluginBin)) return 'absent';
  const entries = fs.readdirSync(pluginBin, { recursive: true }).sort();
  return entries.map((rel) => {
    const stat = fs.statSync(path.join(pluginBin, rel));
    return `${rel}:${stat.size}:${stat.mtimeMs}`;
  }).join('\n');
};
const binBefore = snapshotBin();
// Real run into a temp dir; plugin/ stays untouched and the shipped data must come from the bundle
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-bundle-'));
const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-elsewhere-'));
try {
  const build = spawnSync(process.execPath, ['scripts/bundle-plugin.mjs', '--out', out], { encoding: 'utf8' });
  assert.equal(build.status, 0, `bundle script exits 0: ${build.stderr}`);
  const bundle = path.join(out, 'bin', 'nativ.mjs');
  assert.ok(fs.existsSync(bundle), 'bundle file exists');
  for (const rel of ['data/model-prices.json', 'data/fonts', 'templates']) {
    assert.ok(fs.existsSync(path.join(out, rel)), `bundle ships ${rel}`);
  }
  const home = path.join(elsewhere, 'home');
  fs.mkdirSync(home);
  const opts = { encoding: 'utf8', cwd: elsewhere, env: { ...process.env, NATIV_HOME: home } };
  const run = spawnSync(process.execPath, [bundle, '--version'], opts);
  assert.equal(run.status, 0, `bundled CLI exits 0: ${run.stderr}`);
  assert.equal(run.stdout.trim(), pkg.version, 'bundled CLI prints the package version');
  const target = path.join(elsewhere, 'proj');
  fs.mkdirSync(target);
  const gitInit = spawnSync('git', ['init', '-q', target], { encoding: 'utf8' });
  assert.equal(gitInit.status, 0, `git init works: ${gitInit.stderr}`);
  const init = spawnSync(process.execPath, [bundle, 'init', target], opts);
  assert.ok(!/ENOENT/.test(init.stderr), `init finds its templates: ${init.stderr}`);
  assert.equal(init.status, 0, `bundled init exits 0: ${init.stderr}`);
  const models = spawnSync(process.execPath, [bundle, 'models', target], opts);
  assert.ok(!/ENOENT/.test(models.stderr), `models finds model-prices.json: ${models.stderr}`);
  assert.equal(snapshotBin(), binBefore, 'plugin/bin is untouched');
} finally {
  fs.rmSync(out, { recursive: true, force: true });
  fs.rmSync(elsewhere, { recursive: true, force: true });
}
assert.ok(!fs.existsSync(out), 'temp dir is removed');
console.log('Plugin bundle tests passed');
