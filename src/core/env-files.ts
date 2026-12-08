import fs from 'node:fs';
import path from 'node:path';

/** Shared by the core and the db module; the db env parser re-exports these. */
export const MASK = '••••••••';

/** Env files scanned in order; later files override earlier ones. */
const ENV_FILES = ['.env', '.env.local', '.env.development', '.env.development.local', '.env.production', '.env.production.local'];

/** Parses dotenv-formatted text into key/value pairs without touching process.env. */
export function parseEnvContent(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/);
    if (!match) continue;
    const [, key, rest] = match;
    let value = rest.trim();
    const quote = value[0];
    if ((quote === '"' || quote === "'" || quote === '`') && value.length > 1) {
      const end = value.indexOf(quote, 1);
      value = end === -1 ? value.slice(1) : value.slice(1, end);
      if (quote === '"') value = value.replace(/\\n/g, '\n');
    } else {
      const hash = value.search(/\s#/);
      if (hash !== -1) value = value.slice(0, hash).trim();
    }
    result[key] = value;
  }
  return result;
}

/** Loads and merges all known .env files in `cwd`. Missing/unreadable files are skipped. */
export function loadEnvFiles(cwd: string = process.cwd()): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const file of ENV_FILES) {
    const full = path.join(cwd, file);
    try {
      if (!fs.existsSync(full)) continue;
      Object.assign(merged, parseEnvContent(fs.readFileSync(full, 'utf8')));
    } catch {
      // Unreadable env file — ignore rather than surface its contents in an error.
    }
  }
  return merged;
}
