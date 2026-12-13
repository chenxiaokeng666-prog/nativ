import fs from 'node:fs';
import path from 'node:path';

// Real spelling of the nearest existing ancestor, so 8.3 short names and links match long ones.
function realOfExisting(p: string): string {
  const missing: string[] = [];
  let current = p;
  while (!fs.existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) return p;
    missing.unshift(path.basename(current));
    current = parent;
  }
  return path.join(fs.realpathSync.native(current), ...missing);
}

/** Absolute path by realpath.native, lower-cased on win32, for comparing two spellings. */
export function canonicalPath(p: string): string {
  const real = realOfExisting(path.resolve(p));
  return process.platform === 'win32' ? real.toLowerCase() : real;
}

export function sameCanonicalPath(a: string, b: string): boolean {
  return canonicalPath(a) === canonicalPath(b);
}
