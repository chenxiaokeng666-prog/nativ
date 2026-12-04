import fs from 'node:fs';
import path from 'node:path';
import { isRecord, parseSettings, type Settings } from './schema.js';

const cache = new Map<string, { text: string | null; settings: Settings }>();

function configPath(root: string): string {
  return path.join(root, '.nativ', 'config.json');
}

function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf-8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

function parseText(text: string | null, file: string): unknown {
  if (text === null) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Setting config in ${file} is not valid JSON.`);
  }
}

function readRaw(file: string): unknown {
  return parseText(readText(file), file);
}

// Cached by file content, so rewrites inside one mtime tick are seen.
export function loadSettings(root: string): Settings {
  const file = configPath(root);
  const text = readText(file);
  const hit = cache.get(file);
  if (hit && hit.text === text) return hit.settings;
  const settings = parseSettings(parseText(text, file));
  cache.set(file, { text, settings });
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
