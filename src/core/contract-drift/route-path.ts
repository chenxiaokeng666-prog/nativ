// Route path normalization: every parameter style becomes `{}`, so `/users/:id` equals `/users/{userId}`.

const PARAM_PATTERNS: RegExp[] = [
  /\{[^}]*\}/g, // {id} (OpenAPI, FastAPI style, template placeholders)
  /:[A-Za-z_$][\w$]*(?:\([^)]*\))?[?+*]?/g, // :id, :id?, :id(\\d+)
  /\[\[?(?:\.\.\.)?[^\]]*\]\]?/g, // [id], [...slug], [[...slug]] (Next.js)
  /<[^>]+>/g, // <id>, <int:id>
];

export function normalizeRoutePath(raw: string): string {
  let s = raw.trim().split(/[?#]/)[0];
  for (const re of PARAM_PATTERNS) s = s.replace(re, '{}');
  s = s.split('/').map((seg) => (seg === '*' || seg === '**' ? '{}' : seg)).join('/');
  s = `/${s}`.replace(/\/+/g, '/');
  if (s.length > 1) s = s.replace(/\/$/, '');
  return s.toLowerCase();
}

export function joinRoutePath(...parts: string[]): string {
  return normalizeRoutePath(parts.filter(Boolean).join('/'));
}

/** Joins path parts for display: slashes collapsed, parameter names and case kept. */
export function joinDisplayPath(...parts: string[]): string {
  const s = `/${parts.filter(Boolean).join('/')}`.replace(/\/+/g, '/');
  return s.length > 1 ? s.replace(/\/$/, '') : s;
}

/** True when `full` ends with `tail` on a segment boundary and `tail` has a literal segment. */
export function endsWithRoute(full: string, tail: string): boolean {
  if (tail === '/' || !/\/[^{/]/.test(tail)) return false;
  return full.endsWith(tail); // both start with '/', so the match always starts on a segment
}

const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);

/** Upper-case HTTP method, `*` for any; null for methods the check ignores (HEAD, OPTIONS). */
export function normalizeMethod(raw: string): string | null {
  const m = raw.trim().toUpperCase();
  if (m === 'ALL' || m === '*' || m === 'ANY') return '*';
  if (m === 'DEL') return 'DELETE';
  return METHODS.has(m) ? m : null;
}

export function methodsMatch(a: string, b: string): boolean {
  return a === b || a === '*' || b === '*';
}
