import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveAssetDir } from '../../modules/state/index.js';
import { parsePack, type CheckPack } from './pack-schema.js';

/** Loads every *.json pack in a folder. A missing folder gives an empty list. */
export function loadPacksFrom(dir: string): CheckPack[] {
  if (!fs.existsSync(dir)) return [];
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  return files.map((name) => readPack(path.join(dir, name)));
}

function readPack(file: string): CheckPack {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`Invalid check pack ${file}: not valid JSON (${(err as Error).message})`);
  }
  const pack = parsePack(raw, file);
  const expected = path.basename(file, '.json');
  if (pack.id !== expected) {
    throw new Error(`Invalid check pack ${file}: id: "${pack.id}" must match file name "${expected}"`);
  }
  return pack;
}

/** Folder of shipped packs (repo or plugin bundle), or null when none ships. */
export function shippedPacksDir(moduleUrl: string = import.meta.url): string | null {
  try {
    const dir = resolveAssetDir(moduleUrl, 'packs');
    if (dir !== path.dirname(fileURLToPath(moduleUrl))) return dir;
    // dist/core/packs holds this module, not packs: resolve from its parent folder instead
    return resolveAssetDir(new URL('../pack-loader.js', moduleUrl).href, 'packs');
  } catch {
    return null;
  }
}

export function loadShippedPacks(moduleUrl: string = import.meta.url): CheckPack[] {
  const dir = shippedPacksDir(moduleUrl);
  return dir ? loadPacksFrom(dir) : [];
}
