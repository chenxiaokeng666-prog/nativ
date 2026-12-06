// Single writer: only a state file's owner may write it. Today's other writers sit in a
// baseline that may only shrink. `--write-baseline` rewrites it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baselineFile = 'docs/architecture/single-writer-baseline.json';
const namesFile = 'src/modules/state/state-names.ts';
const STATE_MODULE = 'src/modules/state/';
// Owners by state name; the state module itself may write anything.
const OWNERS = {
  plan: ['src/modules/plan/plan-store.ts'],
  escalations: ['src/modules/governance/escalation-store.ts'],
  config: ['src/modules/settings/settings-write.ts'],
};
const WRITE_CALLS = [
  'writeFileSync', 'writeFile', 'appendFileSync', 'appendFile', 'renameSync', 'rename',
  'copyFileSync', 'rmSync', 'unlinkSync', 'writeJsonAtomicSync', 'savePlan', 'saveTelemetry',
];
const WRITE_RE = new RegExp(String.raw`\b(${WRITE_CALLS.join('|')})\s*\(`);

function tracked(spec) {
  const out = execFileSync('git', ['ls-files', '--', spec], { cwd: root, encoding: 'utf8' });
  return out.split('\n').filter(Boolean);
}

const readText = (file) => fs.readFileSync(path.join(root, file), 'utf8');

// Reads each catalogue entry: name, relative path, and whether it is a folder.
function catalogue() {
  const entries = [];
  const re = /^\s{2}(\w+): (?:state|settings)\('\w+', '([^']+)'(, true)?\)/gm;
  for (const m of readText(namesFile).matchAll(re)) {
    entries.push({ name: m[1], rel: m[2], isDir: Boolean(m[3]) });
  }
  return entries;
}

const entries = catalogue();
assert.ok(entries.length > 30, 'state catalogue parsed');

function referencedNames(text) {
  const found = [];
  // A quoted name anywhere in a statePath file counts, so constants are caught too.
  const usesStatePath = /statePath\(/.test(text);
  for (const e of entries) {
    const viaName = usesStatePath
      && new RegExp(`[\x27"\x60]${e.name}[\x27"\x60]`).test(text);
    const dotted = e.rel.replace(/\./g, '\\.');
    const viaFile = !e.isDir && !e.rel.includes('*')
      && new RegExp(`[\\x27"\\x60/]${dotted}[\\x27"\\x60]`).test(text);
    if (viaName || viaFile) found.push(e.name);
  }
  return found;
}

const current = new Set();
const files = tracked('src').filter((f) => f.endsWith('.ts') && !f.startsWith(STATE_MODULE));
for (const file of files) {
  const text = readText(file);
  if (!WRITE_RE.test(text)) continue;
  for (const name of referencedNames(text)) {
    if (OWNERS[name]?.includes(file)) continue;
    current.add(`${file} writes ${name}`);
  }
}
const sorted = [...current].sort();

if (process.argv.includes('--write-baseline')) {
  const body = { about: 'State writers outside their owner today. This list may only shrink.', writers: sorted };
  fs.writeFileSync(path.join(root, baselineFile), `${JSON.stringify(body, null, 2)}\n`);
  console.log(`wrote ${sorted.length} entries to ${baselineFile}`);
  process.exit(0);
}

assert.deepEqual(tracked(baselineFile), [baselineFile], 'single-writer-baseline.json must be git-tracked');
const baseline = new Set(JSON.parse(readText(baselineFile)).writers);
const added = sorted.filter((v) => !baseline.has(v));
const fixed = [...baseline].filter((v) => !current.has(v));
assert.deepEqual(added, [], `new writers outside the owner:\n${added.join('\n')}`);
assert.deepEqual(fixed, [], `fixed writers still in the baseline, remove them:\n${fixed.join('\n')}`);

console.log(`single writer ok (${sorted.length} baselined)`);
