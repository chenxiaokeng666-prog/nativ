/** Shared matcher for the paths a documenter task may change. */
const BACKSLASH = String.fromCharCode(92);

const EXCLUDED = [
  /^\.ai\//,
  /^\.claude\//,
  /^templates\/claude-agents\//,
  /(^|\/)(AGENTS|CLAUDE|GEMINI)\.md$/i,
];

/** Normalizes to a project-relative forward-slash path, or null for absolute or `..` input. */
export function normalizeDocPath(input: string): string | null {
  const slashed = input.trim().split(BACKSLASH).join('/');
  if (!slashed || slashed.startsWith('/') || /^[a-zA-Z]:/.test(slashed)) return null;
  const parts = slashed.split('/').filter((p) => p && p !== '.');
  if (parts.includes('..') || parts.length === 0) return null;
  return parts.join('/');
}

/** True when a documenter may change the path (README, CHANGELOG, CONTRIBUTING, root *.md, docs/). */
export function isDocPath(input: string): boolean {
  const rel = normalizeDocPath(input);
  if (!rel) return false;
  if (EXCLUDED.some((re) => re.test(rel))) return false;
  if (rel === 'docs' || rel.startsWith('docs/')) return true;
  if (rel.includes('/')) return false;
  return /^(README|CHANGELOG|CONTRIBUTING)/i.test(rel) || /\.md$/i.test(rel);
}
