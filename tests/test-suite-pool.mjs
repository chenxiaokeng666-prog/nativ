import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runPhases, runPool, runSuite } from './helpers/suite-pool.mjs';

// Never more than size at once; results in input order.
let active = 0;
let peak = 0;
const out = await runPool([1, 2, 3, 4, 5, 6], {
  size: 2,
  run: async (n) => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 20));
    active -= 1;
    return n * 2;
  },
});
assert.deepEqual(out, [2, 4, 6, 8, 10, 12]);
assert.equal(peak, 2);

// Fake suites record start and end in a shared log.
const dir = mkdtempSync(path.join(tmpdir(), 'pool-'));
const log = path.join(dir, 'log.txt');
function fake(name, code, ms) {
  const file = path.join(dir, `${name}.mjs`);
  const body = `import { appendFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(log)}, 'start ${name}\\n');
for (let i = 0; i < 3; i++) console.log('${name} line ' + i);
await new Promise((r) => setTimeout(r, ${ms}));
appendFileSync(${JSON.stringify(log)}, 'end ${name}\\n');
process.exit(${code});`;
  writeFileSync(file, body);
  return { name, cmd: process.execPath, args: [file] };
}
const suites = [fake('a', 0, 60), fake('b', 1, 60), fake('c', 0, 60), fake('s', 0, 30)];
const opts = { cwd: dir, env: process.env };
const runOne = (s) => runSuite(s, opts);

const serial = await runPhases(suites, { size: 1, solo: ['s'], run: runOne });
const par = await runPhases(suites, { size: 3, solo: ['s'], run: runOne });
const verdicts = (rs) => rs.map((r) => `${r.name}:${r.code === 0}`).sort();
assert.deepEqual(verdicts(par), verdicts(serial));

// Solo suite starts after every parallel suite ended and overlaps nothing.
const lines = readFileSync(log, 'utf8').trim().split('\n').slice(-8);
assert.equal(lines.slice(-2).join(','), 'start s,end s');
assert.ok(lines.slice(0, 6).every((l) => !l.endsWith(' s')));

// Output stays whole per suite, never interleaved.
for (const r of par) {
  const own = r.output.trim().split('\n');
  assert.equal(own.length, 3);
  assert.ok(own.every((l) => l.startsWith(`${r.name} line`)));
}

// A suite that cannot start fails with its error shown.
const missing = { name: 'nope', cmd: path.join(dir, 'missing-binary'), args: [] };
const bad = await runSuite(missing, opts);
assert.notEqual(bad.code, 0);
assert.match(bad.output, /Could not start nope/);
// Each suite gets its own temp nativ home, removed afterwards.
const homeFile = path.join(dir, 'home.mjs');
writeFileSync(homeFile, `import { existsSync } from 'node:fs';
const h = process.env.NATIV_HOME;
console.log(h + '|' + existsSync(h));`);
const homeSuite = { name: 'home', cmd: process.execPath, args: [homeFile] };
const parentEnv = { ...process.env, NATIV_HOME: 'parent-home' };
const [h1, h2] = await Promise.all([
  runSuite(homeSuite, { cwd: dir, env: parentEnv }),
  runSuite(homeSuite, { cwd: dir, env: parentEnv }),
]);
const [p1, e1] = h1.output.trim().split('|');
const [p2] = h2.output.trim().split('|');
assert.notEqual(p1, p2);
assert.notEqual(p1, 'parent-home');
assert.equal(e1, 'true');
assert.equal(existsSync(p1), false);
assert.equal(parentEnv.NATIV_HOME, 'parent-home');
console.log('suite-pool tests passed');
