// Module boundaries: real imports in tracked src files, checked against the module map.
// Today's violations sit in a baseline that may only shrink. `--write-baseline` rewrites it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mapFile = 'docs/architecture/module-map.json';
const baselineFile = 'docs/architecture/boundary-baseline.json';

function tracked(spec) {
  const out = execFileSync('git', ['ls-files', '--', spec], { cwd: root, encoding: 'utf8' });
  return out.split('\n').filter(Boolean);
}

const readJson = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const map = readJson(mapFile);
const modules = map.modules;
const groups = map.groups;

function toRegex(glob) {
  const body = glob.split('**').map((s) => s.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*'));
  return new RegExp(`^${body.join('.*')}$`);
}

const matches = (globs, file) => (globs ?? []).some((g) => toRegex(g).test(file));

const owners = [
  ...Object.entries(modules).map(([name, m]) => ({ name, kind: 'module', owns: m.owns })),
  ...Object.entries(groups).map(([name, g]) => ({ name, kind: g.kind, owns: g.owns, except: g.except })),
];

function ownerOf(file) {
  const hit = owners.find((o) => matches(o.owns, file) && !matches(o.except, file));
  assert.ok(hit, `no owner for ${file}`);
  return hit;
}

const files = tracked('src').filter((f) => f.endsWith('.ts'));
const fileSet = new Set(files);
assert.ok(files.length > 100, 'tracked src files found');

const IMPORT_RE = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)'(\.{1,2}\/[^']+)'/g;

function resolveImport(from, spec) {
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  const candidates = [base.replace(/\.js$/, '.ts'), `${base}.ts`, `${base}/index.ts`];
  return candidates.find((c) => fileSet.has(c));
}

function importsOf(file) {
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  const targets = new Set();
  for (const m of text.matchAll(IMPORT_RE)) {
    const target = resolveImport(file, m[1]);
    if (target) targets.add(target);
  }
  return [...targets];
}

const isEntry = (name, file) => file === `src/modules/${name}/index.ts`;

function isOptional(name, file) {
  if (modules[name].part !== 'core') return true;
  return Object.values(modules[name].optionalParts ?? {}).some((globs) => matches(globs, file));
}

const violations = new Set();
const interfaceEdges = new Set();
const moduleGraph = new Map(Object.keys(modules).map((n) => [n, new Set()]));

function checkModuleEdge(file, from, target, to) {
  moduleGraph.get(from.name).add(to.name);
  if (!isEntry(to.name, target)) violations.add(`deep: ${file} -> ${target}`);
  if (!map.allowedEdges[from.name].includes(to.name)) {
    violations.add(`forbidden: ${from.name} -> ${to.name} (${file} -> ${target})`);
  }
  if (modules[from.name].part === 'core' && isOptional(to.name, target)) {
    violations.add(`core-to-optional: ${file} -> ${target}`);
  }
}

function checkEdge(file, from, target) {
  const to = ownerOf(target);
  if (to.name === from.name) return;
  if (from.kind === 'module' && to.kind !== 'module') {
    violations.add(`forbidden: ${from.name} -> ${to.name} (${file} -> ${target})`);
    return;
  }
  if (from.kind === 'interface' && to.kind === 'interface') {
    interfaceEdges.add(`interface: ${from.name} -> ${to.name} (${file} -> ${target})`);
    return;
  }
  if (from.kind === 'module') return checkModuleEdge(file, from, target, to);
  if (to.kind === 'module' && !isEntry(to.name, target)) violations.add(`deep: ${file} -> ${target}`);
}

for (const file of files) {
  const from = ownerOf(file);
  for (const target of importsOf(file)) checkEdge(file, from, target);
}

// Module cycles: strongly connected components of the real module graph (Tarjan).
function cycles(graph) {
  const index = new Map();
  const low = new Map();
  const stack = [];
  const out = [];
  let next = 0;
  function connect(v) {
    index.set(v, next);
    low.set(v, next++);
    stack.push(v);
    for (const w of graph.get(v)) {
      if (!index.has(w)) {
        connect(w);
        low.set(v, Math.min(low.get(v), low.get(w)));
      } else if (stack.includes(w)) {
        low.set(v, Math.min(low.get(v), index.get(w)));
      }
    }
    if (low.get(v) !== index.get(v)) return;
    const part = [];
    let w;
    do {
      w = stack.pop();
      part.push(w);
    } while (w !== v);
    if (part.length > 1) out.push(part.sort());
  }
  for (const v of graph.keys()) if (!index.has(v)) connect(v);
  return out;
}

const found = cycles(moduleGraph);
for (const part of found) violations.add(`cycle: ${part.join(' <-> ')}`);

const current = [...violations, ...interfaceEdges].sort();
console.log(`module cycles: ${found.length}`);
console.log(`interface-to-interface edges (reported until milestone 5): ${interfaceEdges.size}`);
for (const edge of [...interfaceEdges].sort()) console.log(`  ${edge}`);

// core-to-optional is never baselined: it fails here and in the baseline file itself.
const isCoreToOptional = (entry) => entry.startsWith('core-to-optional:');
assert.ok(isCoreToOptional('core-to-optional: a.ts -> b.ts'), 'classifier flags a synthetic edge');
assert.ok(!isCoreToOptional('deep: a.ts -> b.ts'), 'classifier ignores other categories');
const coreLeaks = current.filter(isCoreToOptional);
assert.deepEqual(coreLeaks, [], `core imports an optional module:\n${coreLeaks.join('\n')}`);

if (process.argv.includes('--write-baseline')) {
  const body = { about: 'Boundary violations known today. This list may only shrink.', violations: current };
  fs.writeFileSync(path.join(root, baselineFile), `${JSON.stringify(body, null, 2)}\n`);
  console.log(`wrote ${current.length} entries to ${baselineFile}`);
  process.exit(0);
}

assert.deepEqual(tracked(baselineFile), [baselineFile], 'boundary-baseline.json must be git-tracked');
const baselined = readJson(baselineFile).violations;
assert.deepEqual(baselined.filter(isCoreToOptional), [], 'baseline may not hold core-to-optional entries');
const baseline = new Set(baselined);
const added = current.filter((v) => !baseline.has(v));
const fixed = [...baseline].filter((v) => !current.includes(v));
assert.deepEqual(added, [], `new boundary violations:\n${added.join('\n')}`);
assert.deepEqual(fixed, [], `fixed violations still in the baseline, remove them:\n${fixed.join('\n')}`);

console.log(`module boundaries ok (${current.length} baselined)`);
