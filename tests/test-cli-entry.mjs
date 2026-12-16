import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveCliEntry } from '../dist/core/asset-dir.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-cli-entry-'));

const bundle = path.join(root, 'plugin', 'bin', 'nativ.mjs');
fs.mkdirSync(path.dirname(bundle), { recursive: true });
fs.writeFileSync(bundle, '');
assert.equal(resolveCliEntry(pathToFileURL(bundle).href), bundle, 'bundle layout returns the bundle');

const distModule = pathToFileURL(path.join(repo, 'dist', 'app', 'task-gate.js')).href;
assert.equal(resolveCliEntry(distModule), path.join(repo, 'bin', 'cli.js'), 'dist layout');

const lost = pathToFileURL(path.join(root, 'nowhere', 'x.js')).href;
assert.throws(() => resolveCliEntry(lost), /CLI entry not found.*nativ\.mjs|CLI entry not found.*cli\.js/);

fs.rmSync(root, { recursive: true, force: true });
console.log('  ok cli-entry');
