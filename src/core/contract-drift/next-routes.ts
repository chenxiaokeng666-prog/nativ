// Next.js file-based routes: app router `route.ts` handlers and `pages/api` files.
import type { CodeRoute } from './types.js';
import { blankComments } from './source-text.js';

const APP_ROUTE = /(?:^|\/)app\/((?:[^/]+\/)*)route\.(?:ts|js|mjs|tsx|jsx)$/;
const PAGES_API = /(?:^|\/)pages\/(api(?:\/[^/]+)*?)(?:\/index)?\.(?:ts|js|mjs|tsx|jsx)$/;
const EXPORTED_VERB = /\bexport\s+(?:async\s+)?(?:function\s+|const\s+|let\s+)(GET|POST|PUT|PATCH|DELETE)\b/g;
const EXPORT_LIST = /\bexport\s*\{([^}]*)\}/g;

function appSegments(dirs: string): string[] | null {
  const out: string[] = [];
  for (const seg of dirs.split('/').filter(Boolean)) {
    if (seg.startsWith('_')) return null; // private folder: not routed
    if (/^\(.*\)$/.test(seg) || seg.startsWith('@')) continue; // route group or parallel slot
    out.push(seg);
  }
  return out;
}

function exportedVerbs(text: string): string[] {
  const verbs = new Set<string>();
  for (const m of text.matchAll(EXPORTED_VERB)) verbs.add(m[1]);
  for (const m of text.matchAll(EXPORT_LIST)) {
    for (const part of m[1].split(',')) {
      const name = part.trim().split(/\s+as\s+/).pop()?.trim();
      if (name && /^(GET|POST|PUT|PATCH|DELETE)$/.test(name)) verbs.add(name);
    }
  }
  return [...verbs];
}

function pagesVerbs(text: string): string[] {
  const verbs = new Set<string>();
  const re = /(?:\.method\s*===?\s*|case\s+)['"`](GET|POST|PUT|PATCH|DELETE)['"`]/g;
  for (const m of text.matchAll(re)) verbs.add(m[1]);
  return verbs.size ? [...verbs] : ['*'];
}

function lineOf(raw: string, verb: string): number {
  const at = raw.search(new RegExp(`\\b${verb}\\b`));
  return at < 0 ? 1 : raw.slice(0, at).split('\n').length;
}

/** Routes a Next.js file serves, judged by its path; [] for any other file. */
export function nextRoutes(rel: string, raw: string): CodeRoute[] {
  const app = APP_ROUTE.exec(rel);
  if (app) {
    const segs = appSegments(app[1]);
    if (!segs) return [];
    const text = blankComments(raw);
    return exportedVerbs(text).map((method) => ({
      method, path: `/${segs.join('/')}`, file: rel, line: lineOf(text, method), framework: 'next', mounted: true,
    }));
  }
  const pages = PAGES_API.exec(rel);
  if (pages) {
    const text = blankComments(raw);
    if (!/\bexport\s+default\b/.test(text)) return [];
    return pagesVerbs(text).map((method) => ({
      method, path: `/${pages[1]}`, file: rel, line: 1, framework: 'next', mounted: true,
    }));
  }
  return [];
}
