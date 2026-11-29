import fs from 'node:fs';
import path from 'node:path';
import { isRecord, parseSettings, type Settings } from './schema.js';

const cache = new Map<string, { mtimeMs: number; settings: Settings }>();

function configPath(root: string): string {
  return path.join(root, '.nativ', 'config.json');
}

function readRaw(file: string): unknown {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf-8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw err;
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Setting config in ${file} is not valid JSON.`);
  }
}

// Cached by file mtime. Imports nothing heavy: the hook path calls it.
export function loadSettings(root: string): Settings {
  const file = configPath(root);
  const mtimeMs = fs.existsSync(file) ? fs.statSync(file).mtimeMs : -1;
  const hit = cache.get(file);
  if (hit && hit.mtimeMs === mtimeMs) return hit.settings;
  const settings = parseSettings(readRaw(file));
  cache.set(file, { mtimeMs, settings });
  return settings;
}

function merge(base: Record<string, unknown>, patch: Record<string, unknown>) {
  const out = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    const current = out[key];
    out[key] = isRecord(value) && isRecord(current) ? merge(current, value) : value;
  }
  return out;
}

// Merge a patch into the file, validate, write atomically; unknown keys survive.
export function writeSettings(root: string, patch: Record<string, unknown>): Settings {
  const file = configPath(root);
  const raw = readRaw(file);
  const merged = merge(isRecord(raw) ? raw : {}, patch);
  const settings = parseSettings(merged);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(merged, null, 2) + '\n');
  fs.renameSync(tmp, file);
  cache.delete(file);
  return settings;
}
