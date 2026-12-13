import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const map = JSON.parse(fs.readFileSync(path.join(root, 'docs/architecture/module-map.json'), 'utf8'));

function toRegex(glob) {
  const esc = (s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp("^" + glob.split("**").map((p) => p.split("*").map(esc).join("[^/]*")).join(".*") + "$");
}
const owns = (mod, file) => (map.modules[mod].owns ?? []).some((g) => toRegex(g).test(file));
const ownerOf = (file) => Object.keys(map.modules).find((m) => owns(m, file));

const modulesDir = path.join(root, 'dist', 'modules');
const names = fs.readdirSync(modulesDir).filter((n) => fs.existsSync(path.join(modulesDir, n, 'index.js')));
assert.ok(names.length >= 3, 'module entries built');

for (const name of names) {
  assert.ok(map.modules[name], `${name}: entry has a module in the map`);
  const entry = path.join(modulesDir, name, 'index.js');
  const text = fs.readFileSync(entry, 'utf8');
  const targets = [...text.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
  assert.ok(targets.length > 0, `${name}: re-exports something`);
  for (const t of targets) {
    const abs = path.resolve(path.dirname(entry), t);
    const src = path.relative(path.join(root, 'dist'), abs).split(path.sep).join('/').replace(/\.js$/, '.ts');
    const owner = ownerOf(`src/${src}`);
    assert.equal(owner, name, `${name} re-exports src/${src} owned by ${owner}`);
  }
  const mod = await import(pathToFileURL(entry).href);
  assert.ok(Object.keys(mod).length > 0, `${name}: loads with exports`);
}
console.log('module entries ok');
