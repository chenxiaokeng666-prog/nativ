// Fails when a tests/test-*.mjs file is neither registered in run-all nor excluded.
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SUITE_NAMES, EXCLUDED } from './run-all.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const files = readdirSync(dir).filter((f) => /^test-.*\.mjs$/.test(f));
const names = files.map((f) => f.slice('test-'.length, -'.mjs'.length));
const known = new Set([...SUITE_NAMES, ...Object.keys(EXCLUDED ?? {})]);

const loose = names.filter((n) => !known.has(n));
const registered = new Set(SUITE_NAMES);
const both = Object.keys(EXCLUDED ?? {}).filter((n) => registered.has(n));
const missing = [...registered].filter((n) => !names.includes(n));
const blank = Object.entries(EXCLUDED ?? {}).filter(([, why]) => !why).map(([n]) => n);

const problems = [];
if (loose.length) problems.push(`neither registered nor excluded: ${loose.join(', ')}`);
if (both.length) problems.push(`both registered and excluded: ${both.join(', ')}`);
if (missing.length) problems.push(`registered but no file: ${missing.join(', ')}`);
if (blank.length) problems.push(`excluded without a reason: ${blank.join(', ')}`);

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`suite registry ok (${names.length} files)`);
