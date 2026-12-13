import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

console.log('--- Starting No Hardcoded Models Verification ---');

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MODEL_RE =
  /\b(haiku|sonnet|opus|claude-[a-z0-9.-]*\d[a-z0-9.-]*|gpt-\d[\w.-]*|gemini-\d[\w.-]*)\b/i;
const EXCLUDED = new Set(['data/model-prices.json']);
// Keep small. Format: 'file:line' -> one-line reason.
const ALLOW = new Map([]);

const tracked = execFileSync('git', ['ls-files', 'src', 'templates', 'plugin'], {
  cwd: repoRoot,
  encoding: 'utf8',
}).split('\n').filter(Boolean);

const hits = [];
for (const file of tracked) {
  if (EXCLUDED.has(file)) continue;
  const full = path.join(repoRoot, file);
  if (!fs.existsSync(full)) continue;
  const buf = fs.readFileSync(full);
  if (buf.includes(0)) continue;
  buf.toString('utf8').split('\n').forEach((line, i) => {
    const key = `${file}:${i + 1}`;
    if (MODEL_RE.test(line) && !ALLOW.has(key)) hits.push(`${key}: ${line.trim().slice(0, 100)}`);
  });
}

if (hits.length > 0) {
  console.error(`Found ${hits.length} hardcoded model name(s):`);
  for (const h of hits) console.error(`  ${h}`);
  process.exit(1);
}
console.log('PASS: no hardcoded model names');
