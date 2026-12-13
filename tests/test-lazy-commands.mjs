// The CLI entry must not statically load the Studio server, database or runner code.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import assert from 'node:assert/strict';

const root = new URL('../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const read = (p) => readFileSync(join(root, p), 'utf8');
// Type-only imports are erased at build time, so they load nothing.
const STATIC = /^(?:import|export)(?! type)(?:[^;]*?from)?\s*'([^']+)';/gms;
const staticImports = (text) => [...text.matchAll(STATIC)].map((m) => m[1]);
const heavy = /(^|\/)(server|db|runner)\//;
// Pure db helpers (no driver, no connection) that core code may import statically.
const lightDb = /db\/(types|diff|env-parser)\.js$/;
const heavyCommands = /commands\/(db|queue|runs|mcp)\.js$/;

// Resolve a relative .js specifier to the .ts file in src/; null for packages and node builtins.
function resolveSpec(from, spec) {
  if (!spec.startsWith('.')) return null;
  const base = normalize(join(dirname(from), spec)).replaceAll('\\', '/');
  const candidates = [base.replace(/\.js$/, '.ts'), base.replace(/\.js$/, '/index.ts'), `${base}.ts`];
  return candidates.find((c) => existsSync(join(root, c))) ?? null;
}

// Walk the static import graph from src/index.ts; heavy code must be reached only lazily.
export function reachableFrom(entry, readFile = read) {
  const seen = new Set([entry]);
  const queue = [entry];
  const violations = [];
  while (queue.length) {
    const file = queue.shift();
    for (const spec of staticImports(readFile(file))) {
      const target = resolveSpec(file, spec);
      const key = target ? target.replace(/\.ts$/, '.js') : spec;
      if ((heavy.test(key) && !lightDb.test(key)) || heavyCommands.test(key)) violations.push(`${file} -> ${spec}`);
      if (target && !seen.has(target)) {
        seen.add(target);
        queue.push(target);
      }
    }
  }
  return { seen, violations };
}

const { seen, violations } = reachableFrom('src/index.ts');
assert.ok(seen.size > 5, 'import graph walk found the CLI modules');
assert.deepEqual(violations, [], `heavy modules statically reachable from index.ts: ${violations}`);

// The walk must catch a planted static import, and must ignore a dynamic one.
const planted = (f) => (f === 'src/index.ts' ? "import { x } from './core/version.js';" : read(f));
const withStatic = (f) => (f === 'src/core/version.ts' ? "import '../server/x.js';" : planted(f));
assert.equal(reachableFrom('src/index.ts', withStatic).violations.length, 1, 'planted import is caught');
const withDynamic = (f) => (f === 'src/core/version.ts' ? "const m = () => import('../server/x.js');" : planted(f));
assert.deepEqual(reachableFrom('src/index.ts', withDynamic).violations, [], 'dynamic import is allowed');

const registry = read('src/commands/registry.ts');
assert.deepEqual(staticImports(registry), [], 'registry has no static imports');
for (const name of ['db', 'queue', 'runs', 'mcp']) {
  assert.ok(registry.includes(`import('./${name}.js')`), `registry loads ${name} lazily`);
}
console.log('lazy commands ok');
