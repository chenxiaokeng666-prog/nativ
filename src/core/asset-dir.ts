import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Finds a shipped asset folder (data, templates, data/fonts) from the calling module's URL.
 * Bundle layout: <out>/bin/nativ.mjs next to <out>/<asset>. Repo layout: dist/<sub>/x.js.
 */
export function resolveAssetDir(moduleUrl: string, asset: string): string {
  const here = path.dirname(fileURLToPath(moduleUrl));
  const candidates = [1, 2, 3].map((up) => path.resolve(here, ...Array(up).fill('..'), asset));
  const found = candidates.find((dir) => fs.existsSync(dir));
  if (found) return found;
  throw new Error(`Asset folder "${asset}" not found; looked in: ${candidates.join(', ')}`);
}

/** The CLI entry of a clone at `root`, not the running nativ's own entry. */
export function cliEntryIn(root: string): string {
  return path.join(root, 'bin', 'cli.js');
}

/**
 * Finds the CLI entry from the calling module's URL. Bundle layout: the bundle file itself
 * (<out>/bin/nativ.mjs). Dist layout: <package>/bin/cli.js above dist/<sub>/x.js.
 */
export function resolveCliEntry(moduleUrl: string): string {
  const file = fileURLToPath(moduleUrl);
  if (path.basename(file) === 'nativ.mjs' && fs.existsSync(file)) return file;
  const here = path.dirname(file);
  const dist = [1, 2, 3].map((up) => path.resolve(here, ...Array(up).fill('..'), 'bin', 'cli.js'));
  const found = dist.find((entry) => fs.existsSync(entry));
  if (found) return found;
  throw new Error(`CLI entry not found; looked for ${file} (bundle) and ${dist.join(', ')}`);
}
