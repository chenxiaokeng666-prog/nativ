import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const allowed = 'src/core/asset-dir.ts';
const tracked = execFileSync('git', ['ls-files', 'src'], { cwd: repoRoot, encoding: 'utf8' })
  .split('\n')
  .filter((file) => /\.(ts|tsx|mjs|js)$/.test(file));

const buildsCliPath = (text) => /['"]bin['"]\s*,\s*['"]cli\.js['"]|bin\/cli\.js['"`]/.test(text);
const { readFileSync } = await import('node:fs');
const offenders = tracked
  .filter((file) => file !== allowed)
  .filter((file) => buildsCliPath(readFileSync(path.join(repoRoot, file), 'utf8')));

assert.deepEqual(offenders, [], `Only ${allowed} may build a path to bin/cli.js: ${offenders.join(', ')}`);
console.log('PASS: only asset-dir.ts builds a path to bin/cli.js');
