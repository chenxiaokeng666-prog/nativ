import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';

console.log('--- Codex trust is read from its config, never written ---');

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(repoRoot, 'dist', 'providers', 'codex-trust.js');
const { isCodexTrusted, parseTrustedProjects } = await import(pathToFileURL(file).href);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-trust-'));
const home = path.join(tmp, 'codex-home');
fs.mkdirSync(home);
const repo = path.join(tmp, 'repo');
const sub = path.join(repo, 'pkg', 'inner');
fs.mkdirSync(sub, { recursive: true });
fs.mkdirSync(path.join(repo, '.git'));
const env = { CODEX_HOME: home };
const cfg = path.join(home, 'config.toml');
const esc = (p) => p.replace(/\\/g, '\\\\');

assert.equal(isCodexTrusted(repo, env), false, 'missing config');

fs.writeFileSync(cfg, `[projects."${esc(repo)}"]\ntrust_level = "trusted"\n`);
assert.equal(isCodexTrusted(repo, env), true, 'basic string, cwd');
assert.equal(isCodexTrusted(sub, env), true, 'git root of a subdirectory');
assert.equal(isCodexTrusted(tmp, env), false, 'parent is not trusted');

fs.writeFileSync(cfg, `[projects.'${repo}']\ntrust_level = 'trusted'\n`);
assert.equal(isCodexTrusted(repo, env), true, 'literal string');

fs.writeFileSync(cfg, `[projects."${esc(repo)}"]\ntrust_level = "untrusted"\n`);
assert.equal(isCodexTrusted(repo, env), false, 'other value');

fs.writeFileSync(cfg, `[projects."${esc(repo)}"]\nother = 1\n[other]\ntrust_level = "trusted"\n`);
assert.equal(isCodexTrusted(repo, env), false, 'trust_level in another table');

fs.writeFileSync(cfg, `[projects."${esc(repo)}/"]\ntrust_level = "trusted"\n`);
assert.equal(isCodexTrusted(repo, env), true, 'trailing slash ignored');

if (process.platform === 'win32') {
  fs.writeFileSync(cfg, `[projects."${esc(repo.toUpperCase())}"]\ntrust_level = "trusted"\n`);
  assert.equal(isCodexTrusted(repo, env), true, 'case-insensitive on Windows');
  fs.writeFileSync(cfg, `[projects."${esc('\\\\?\\' + repo)}"]\ntrust_level = "trusted"\n`);
  assert.equal(isCodexTrusted(repo, env), true, 'extended-length prefix');
}

assert.deepEqual(parseTrustedProjects('[projects."C:\\\\a\\\\b"]\ntrust_level="trusted"'), ['C:\\a\\b']);

const before = fs.readFileSync(cfg, 'utf8');
isCodexTrusted(repo, env);
assert.equal(fs.readFileSync(cfg, 'utf8'), before, 'config untouched');

fs.rmSync(tmp, { recursive: true, force: true });
console.log('PASS');
