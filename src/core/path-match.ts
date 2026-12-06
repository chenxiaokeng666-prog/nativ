/** Path normalising and target matching shared by the guards. */

export const CASE_INSENSITIVE = process.platform === 'win32' || process.platform === 'darwin';

export function normalizeSlashes(p: string): string {
  return p.replace(/\\/g, '/');
}

function comparable(p: string): string {
  const n = normalizeSlashes(p);
  return CASE_INSENSITIVE ? n.toLowerCase() : n;
}

function globToRegExp(glob: string): RegExp {
  let out = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        out += '.*';
        i++;
        if (glob[i + 1] === '/') i++;
      } else {
        out += '[^/]*';
      }
    } else if (c === '?') out += '[^/]';
    else out += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${out}$`, CASE_INSENSITIVE ? 'i' : '');
}

/** A target entry matches an exact file, a directory prefix (`src/x` or `src/x/`), or a glob. */
export function matchesTarget(relPath: string, target: string): boolean {
  const entry = normalizeSlashes(target.trim()).replace(/^\.\//, '');
  if (!entry) return false;
  const file = comparable(relPath);
  if (/[*?]/.test(entry)) return globToRegExp(entry).test(relPath);
  const dir = comparable(entry.replace(/\/$/, ''));
  return file === dir || (entry.endsWith('/') && file.startsWith(`${dir}/`));
}

