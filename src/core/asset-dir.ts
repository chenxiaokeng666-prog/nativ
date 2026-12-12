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
