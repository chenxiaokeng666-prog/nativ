// The CLI entry must not statically load the Studio server, database or runner code.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const staticImports = (text) => [...text.matchAll(/^import[^;]*?from '([^']+)';/gms)].map((m) => m[1]);
const heavy = /(^|\/)(server|db|runner)\//;
const heavyCommands = /commands\/(db|queue|runs|mcp)\.js$/;

const index = staticImports(read('src/index.ts'));
for (const spec of index) {
  assert.ok(!heavy.test(spec), `index.ts statically imports ${spec}`);
  assert.ok(!heavyCommands.test(spec), `index.ts statically imports ${spec}`);
}
assert.ok(index.includes('./commands/registry.js'), 'index.ts uses the registry');

const registry = read('src/commands/registry.ts');
assert.deepEqual(staticImports(registry), [], 'registry has no static imports');
for (const name of ['db', 'queue', 'runs', 'mcp']) {
  assert.ok(registry.includes(`import('./${name}.js')`), `registry loads ${name} lazily`);
}
console.log('lazy commands ok');
