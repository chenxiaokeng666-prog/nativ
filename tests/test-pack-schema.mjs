// Pack schema and loader: valid, invalid shapes, missing folder, resolver, tracked packs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parsePack } from '../dist/core/packs/pack-schema.js';
import { loadPacksFrom, shippedPacksDir, loadShippedPacks } from '../dist/core/packs/pack-loader.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const valid = () => ({
  id: 'demo',
  name: 'Demo',
  formatVersion: 1,
  detect: { allFiles: ['package.json'], packageJson: { anyDependency: ['typescript'] } },
  checks: [
    { id: 'typecheck', kind: 'static-config', command: 'npx tsc --noEmit', timeoutSeconds: 180 },
    { id: 'build', kind: 'integration', command: '{pm} run build', requires: { packageJson: { scripts: ['build'] } } },
  ],
});

assert.equal(parsePack(valid(), 'demo.json').id, 'demo');

const bad = {
  'missing id': (p) => { delete p.id; },
  'wrong formatVersion': (p) => { p.formatVersion = 2; },
  'unknown detect key': (p) => { p.detect.bogus = ['x']; },
  'empty checks': (p) => { p.checks = []; },
  'check without command': (p) => { delete p.checks[0].command; },
  'negative timeout': (p) => { p.checks[0].timeoutSeconds = -1; },
  'unknown top key': (p) => { p.extra = true; },
};
const fields = {
  'missing id': 'id', 'wrong formatVersion': 'formatVersion', 'unknown detect key': 'detect',
  'empty checks': 'checks', 'check without command': 'checks.0.command',
  'negative timeout': 'checks.0.timeoutSeconds', 'unknown top key': '(root)',
};
for (const [name, mutate] of Object.entries(bad)) {
  const pack = valid();
  mutate(pack);
  assert.throws(() => parsePack(pack, 'demo.json'), (e) =>
    e.message.includes('demo.json') && e.message.includes(fields[name]), name);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'packs-'));
assert.deepEqual(loadPacksFrom(path.join(tmp, 'nope')), []);

const dir = path.join(tmp, 'packs');
fs.mkdirSync(dir);
fs.writeFileSync(path.join(dir, 'demo.json'), JSON.stringify(valid()));
assert.deepEqual(loadPacksFrom(dir).map((p) => p.id), ['demo']);

// Resolver: a module at <tmp>/dist/core/x.js finds <tmp>/packs.
const fakeModule = pathToFileURL(path.join(tmp, 'dist', 'core', 'x.js')).href;
assert.equal(shippedPacksDir(fakeModule), dir);
assert.deepEqual(loadShippedPacks(fakeModule).map((p) => p.id), ['demo']);

fs.writeFileSync(path.join(dir, 'broken.json'), JSON.stringify({ ...valid(), id: 'broken', checks: 'x' }));
assert.throws(() => loadPacksFrom(dir), (e) => e.message.includes('broken.json') && e.message.includes('checks'));
fs.writeFileSync(path.join(dir, 'broken.json'), '{nope');
assert.throws(() => loadPacksFrom(dir), /broken\.json.*not valid JSON/);
fs.writeFileSync(path.join(dir, 'broken.json'), JSON.stringify({ ...valid(), id: 'other' }));
assert.throws(() => loadPacksFrom(dir), /broken\.json.*id/);
fs.rmSync(tmp, { recursive: true, force: true });

// Every tracked packs/*.json is valid.
const tracked = execFileSync('git', ['ls-files', '--', 'packs/*.json'], { cwd: root, encoding: 'utf8' })
  .split('\n').filter(Boolean);
for (const rel of tracked) {
  const raw = JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
  assert.equal(parsePack(raw, rel).id, path.basename(rel, '.json'));
}
// Real repo layout: dist/core/packs/pack-loader.js beside <root>/packs/*.json.
const layoutTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-layout-'));
const layoutPacks = path.join(layoutTmp, 'packs');
fs.mkdirSync(layoutPacks);
fs.writeFileSync(path.join(layoutPacks, 'demo.json'), JSON.stringify(valid()));
const repoLayout = pathToFileURL(path.join(layoutTmp, 'dist', 'core', 'packs', 'pack-loader.js')).href;
assert.equal(shippedPacksDir(repoLayout), layoutPacks);
assert.deepEqual(loadShippedPacks(repoLayout).map((p) => p.id), ['demo']);
// Bundle layout: <out>/bin/nativ.mjs beside <out>/packs.
const bundleLayout = pathToFileURL(path.join(layoutTmp, 'bin', 'nativ.mjs')).href;
assert.equal(shippedPacksDir(bundleLayout), layoutPacks);
fs.rmSync(layoutTmp, { recursive: true, force: true });

// A module URL with no packs folder anywhere fails loudly, naming packs.
const emptyTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-none-'));
const lonely = pathToFileURL(path.join(emptyTmp, 'a', 'b', 'c', 'd', 'pack-loader.js')).href;
fs.mkdirSync(path.join(emptyTmp, 'a', 'b', 'c', 'd'), { recursive: true });
assert.throws(() => loadShippedPacks(lonely), /packs/);
assert.throws(() => shippedPacksDir(lonely), /packs/);
assert.deepEqual(loadPacksFrom(path.join(emptyTmp, 'missing')), []);
fs.rmSync(emptyTmp, { recursive: true, force: true });

const shippedIds =loadShippedPacks().map((p) => p.id).sort();
assert.deepEqual(shippedIds, ['flutter', 'go', 'js-web', 'node-typescript', 'python']);
console.log('pack-schema ok');
