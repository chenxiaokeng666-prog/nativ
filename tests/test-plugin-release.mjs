import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

console.log('--- Starting Plugin Release Tests ---');

const root = path.resolve('.');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const pkg = JSON.parse(read('package.json'));
const release = read('.github/workflows/release.yml');
const ci = read('.github/workflows/ci.yml');

function run(script, args) {
  return spawnSync(process.execPath, [path.join(root, script), ...args], { encoding: 'utf8' });
}

function order(text, needles, label) {
  let last = -1;
  for (const needle of needles) {
    const at = text.indexOf(needle, last + 1);
    assert.ok(at > last, `${label}: "${needle}" missing or out of order`);
    last = at;
  }
}

// Path check on a temp plugin folder
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-plugin-'));
fs.cpSync(path.join(root, 'plugin'), tmp, { recursive: true });
fs.rmSync(path.join(tmp, 'bin'), { recursive: true, force: true });
const failed = run('scripts/check-plugin-paths.mjs', ['--plugin', tmp]);
assert.notEqual(failed.status, 0, 'check fails without bin/nativ.mjs');
assert.ok(failed.stderr.includes('bin/nativ.mjs'), 'check names the missing path');
const built = run('scripts/bundle-plugin.mjs', ['--out', tmp]);
assert.equal(built.status, 0, built.stderr);
const passed = run('scripts/check-plugin-paths.mjs', ['--plugin', tmp]);
assert.equal(passed.status, 0, passed.stderr);
fs.rmSync(tmp, { recursive: true, force: true });

// package.json
assert.equal(
  pkg.scripts.prepublishOnly,
  'npm run build && node scripts/sync-plugin.mjs --check && npm run bundle-plugin'
    + ' && node scripts/check-plugin-paths.mjs',
);

// ci.yml
order(ci, ['run: npm test', 'bundle-plugin', 'check-plugin-paths'], 'ci.yml');

// release.yml: publish while still on the tag, before the append step commits the bundle elsewhere
order(release, [
  'npm test', 'bundle-plugin', 'check-plugin-paths', 'npm publish', 'plugin-release', 'git push',
], 'release.yml');
assert.match(release, /contents: write/, 'release job can push');
assert.match(release, /id-token: write/, 'release job can use trusted publishing');
assert.ok(!/NPM_TOKEN|NODE_AUTH_TOKEN/.test(release), 'release publishes without a stored npm token');
assert.ok(!/--force|git push[^\n]*(\s-f\b|\s\+)/.test(release), 'no force push');
assert.match(release, /git (fetch|checkout)[^\n]*plugin-release/, 'builds on plugin-release');
assert.match(release, /git commit[^\n]*\$\{?\{?\s*(github\.ref_name|GITHUB_REF_NAME)/, 'commit names the tag');
for (const dir of ['bin', 'templates', 'data', 'packs', 'package.json']) {
  assert.ok(release.includes(`plugin/${dir}`), `release force-adds plugin/${dir}`);
}
assert.ok(release.includes('git add -f'), 'bundle is added with git add -f');

console.log('Plugin release tests passed.');
