import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const HEADER = /^\s*\[\s*projects\s*\.\s*("(?:[^"\\]|\\.)*"|'[^']*')\s*\]\s*(?:#.*)?$/;
const TRUST = /^\s*trust_level\s*=\s*("(?:[^"\\]|\\.)*"|'[^']*')\s*(?:#.*)?$/;
const ANY_TABLE = /^\s*\[/;
const ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r', '"': '"', '\\': '\\' };

/** Reads a TOML string token: literal '...' as is, basic "..." with escapes decoded. */
function tomlString(token: string): string {
  const body = token.slice(1, -1);
  if (token.startsWith("'")) return body;
  return body.replace(/\\(.)/g, (m, c: string) => ESCAPES[c] ?? m);
}

/** Collects the project paths whose trust_level is "trusted". */
export function parseTrustedProjects(text: string): string[] {
  const trusted: string[] = [];
  let current: string | null = null;
  for (const line of text.split(/\r?\n/)) {
    const header = HEADER.exec(line);
    if (header) {
      current = tomlString(header[1]);
      continue;
    }
    if (ANY_TABLE.test(line)) {
      current = null;
      continue;
    }
    const trust = TRUST.exec(line);
    if (trust && current !== null && tomlString(trust[1]) === 'trusted') trusted.push(current);
  }
  return trusted;
}

/** Same spelling rules Codex uses: no \\?\ prefix, no trailing slash, case-blind on Windows. */
function normalizeKey(p: string): string {
  let key = p.startsWith('\\\\?\\') ? p.slice(4) : p;
  while (key.length > 1 && /[\\/]$/.test(key)) key = key.slice(0, -1);
  return process.platform === 'win32' ? key.toLowerCase() : key;
}

function gitRoot(start: string): string | null {
  let dir = start;
  for (;;) {
    if (fs.existsSync(path.join(dir, '.git'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function spellings(dir: string): string[] {
  const out = [dir];
  try {
    out.unshift(fs.realpathSync(dir));
  } catch {
    // A path that cannot be resolved is still checked as given.
  }
  return out;
}

function configPath(env: NodeJS.ProcessEnv): string {
  const home = env.CODEX_HOME || path.join(os.homedir(), '.codex');
  return path.join(home, 'config.toml');
}

/** True when Codex's own config marks cwd or its git root trusted. Read only. */
export function isCodexTrusted(cwd: string, env: NodeJS.ProcessEnv = process.env): boolean {
  let text: string;
  try {
    text = fs.readFileSync(configPath(env), 'utf8');
  } catch {
    return false;
  }
  const trusted = new Set(parseTrustedProjects(text).map(normalizeKey));
  const root = gitRoot(cwd);
  const dirs = root && root !== cwd ? [cwd, root] : [cwd];
  return dirs.flatMap(spellings).some((d) => trusted.has(normalizeKey(d)));
}
