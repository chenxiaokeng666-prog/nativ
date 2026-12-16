#!/usr/bin/env node
// A hook that points at a missing file blocks every tool call, so fail the release early.
// Usage: node scripts/check-plugin-paths.mjs [--plugin <dir>] [--bundled]
// Without --bundled, files that bundle-plugin generates (see .gitignore) may be absent.
// --bundled requires them, including the hook program, as in a built or installed plugin.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT_PATH = /\$\{CLAUDE_PLUGIN_ROOT\}\/([^\s"']+)/g;
const GENERATED = ['bin/', 'templates/', 'data/', 'packs/'];
const HOOK_PROGRAM = 'bin/nativ.mjs';
const CONFIG_FILES = ['hooks/hooks.json', '.mcp.json'];

function parsePlugin(argv) {
  const at = argv.indexOf('--plugin');
  if (at === -1) return path.join(repoRoot, 'plugin');
  if (!argv[at + 1]) throw new Error('--plugin needs a directory');
  return path.resolve(argv[at + 1]);
}

function collectStrings(value, out) {
  if (typeof value === 'string') out.push(value);
  else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) collectStrings(item, out);
  }
  return out;
}

export function findMissingPaths(pluginDir, bundled = false) {
  const missing = [];
  for (const file of CONFIG_FILES) {
    const full = path.join(pluginDir, file);
    if (!fs.existsSync(full)) continue;
    const strings = collectStrings(JSON.parse(fs.readFileSync(full, 'utf8')), []);
    for (const text of strings) {
      for (const match of text.matchAll(ROOT_PATH)) {
        if (!bundled && GENERATED.some((dir) => match[1].startsWith(dir))) continue;
        if (!fs.existsSync(path.join(pluginDir, match[1]))) missing.push(`${file}: ${match[1]}`);
      }
    }
  }
  return missing;
}

export function findMissingHookProgram(pluginDir) {
  const program = path.join(pluginDir, HOOK_PROGRAM);
  return fs.existsSync(program) ? [] : [`${HOOK_PROGRAM} (the hook program)`];
}

// No --bin: the bundle must find its own CLI entry, as in an installed plugin.
export function runBundledSelftest(pluginDir) {
  const program = path.join(pluginDir, HOOK_PROGRAM);
  const run = spawnSync(process.execPath, [program, 'hook', 'selftest', '--cli', 'claude'], {
    encoding: 'utf8',
  });
  if (run.status === 0) return [];
  console.error(run.stdout + run.stderr);
  return ['bundled hook selftest for claude failed'];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const pluginDir = parsePlugin(args);
  const bundled = args.includes('--bundled');
  const missing = findMissingPaths(pluginDir, bundled);
  if (bundled) missing.push(...findMissingHookProgram(pluginDir));
  for (const item of missing) console.error(`Missing plugin path: ${item}`);
  if (bundled && !missing.length) missing.push(...runBundledSelftest(pluginDir));
  process.exit(missing.length ? 1 : 0);
}
