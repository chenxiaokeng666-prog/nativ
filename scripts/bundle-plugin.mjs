#!/usr/bin/env node
/**
 * Builds the plugin CLI: one ESM file, plugin/bin/nativ.mjs, plus plugin/templates, plugin/data and
 * plugin/packs. Database drivers and Firestore stay out of the bundle (they load only when used).
 * The output is git-ignored; a release job publishes it. Run `npm run build` first.
 *
 * Usage: node scripts/bundle-plugin.mjs [--out <pluginDir>]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const EXTERNAL_DRIVERS = ['mysql2', 'pg', 'mongodb', '@google-cloud/firestore'];
export const COPIED_DIRS = ['templates', 'data', 'packs'];
const COPIED_FILES = ['package.json'];

function parseOut(argv) {
  const at = argv.indexOf('--out');
  if (at === -1) return path.join(repoRoot, 'plugin');
  if (!argv[at + 1]) throw new Error('--out needs a directory');
  return path.resolve(argv[at + 1]);
}

async function loadEsbuild() {
  try {
    return await import('esbuild');
  } catch (err) {
    throw new Error(`esbuild is not installed (npm i -D esbuild): ${err.message}`);
  }
}

export async function bundlePlugin(pluginDir) {
  const esbuild = await loadEsbuild();
  await esbuild.build({
    entryPoints: [path.join(repoRoot, 'bin', 'cli.js')],
    outfile: path.join(pluginDir, 'bin', 'nativ.mjs'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    external: EXTERNAL_DRIVERS,
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  });
  for (const dir of COPIED_DIRS) {
    const from = path.join(repoRoot, dir);
    if (!fs.existsSync(from)) continue;
    fs.cpSync(from, path.join(pluginDir, dir), { recursive: true });
  }
  // The bundled CLI reads its version from this file
  for (const file of COPIED_FILES) fs.copyFileSync(path.join(repoRoot, file), path.join(pluginDir, file));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await bundlePlugin(parseOut(process.argv.slice(2)));
}
