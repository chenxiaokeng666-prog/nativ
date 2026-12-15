// All routes a JS/TS project serves: per-file scans joined with the mount prefixes between files.
import path from 'node:path';
import type { CodeRoute } from './types.js';
import { scanJsFile, type FileScan } from './js-routes.js';
import { nextRoutes } from './next-routes.js';
import { listRouteSources, readSource } from './source-files.js';
import { joinDisplayPath, joinRoutePath } from './route-path.js';

const EXT_ORDER = ['.ts', '.tsx', '.js', '.mjs', '.cjs', '.jsx', '.mts', '.cts'];
const MAX_DEPTH = 8;

function resolveSpec(from: string, spec: string, files: Set<string>): string | null {
  if (!spec.startsWith('.')) return null;
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  const stem = base.replace(/\.(?:m|c)?js$/, '');
  const candidates = [base, ...EXT_ORDER.map((e) => stem + e), ...EXT_ORDER.map((e) => `${stem}/index${e}`)];
  return candidates.find((c) => files.has(c)) ?? null;
}

/** Prefix of each local receiver from in-file mounts and constructor options (`basePath`, `prefix`). */
function localPrefixes(scan: FileScan): Map<string, string> {
  const out = new Map(scan.receiverPrefix);
  for (let pass = 0; pass < 4; pass++) {
    for (const m of scan.mounts) {
      if (!m.local) continue;
      const own = scan.receiverPrefix.get(m.local) ?? '';
      out.set(m.local, joinDisplayPath(out.get(m.receiver) ?? '', m.prefix ?? '', own));
    }
  }
  return out;
}

/** `known` is false when the prefix of this mount, or of a receiver above it, could not be resolved. */
interface Edge { from: string; prefix: string; known: boolean }

/** Every route found in the project. With `only`, files outside it are read just for their mounts. */
export function extractCodeRoutes(root: string, only?: (rel: string) => boolean): CodeRoute[] {
  const files = listRouteSources(root);
  const fileSet = new Set(files);
  const scans = new Map<string, FileScan>();
  const routes: CodeRoute[] = [];
  const read = (rel: string) => {
    const text = readSource(root, rel);
    if (text === null) return;
    routes.push(...nextRoutes(rel, text));
    const scan = scanJsFile(text);
    if (scan) scans.set(rel, scan);
  };
  if (only) {
    for (const rel of files.filter(only)) read(rel);
    const any = routes.length > 0 || [...scans.values()].some((s) => s.routes.length > 0);
    if (!any) return [];
    for (const rel of files.filter((f) => !only(f))) read(rel);
  } else {
    for (const rel of files) read(rel);
  }

  const inbound = new Map<string, Edge[]>();
  let nestPrefix = '';
  for (const [rel, scan] of scans) {
    if (scan.nestGlobalPrefix) nestPrefix = scan.nestGlobalPrefix;
    const local = localPrefixes(scan);
    for (const m of scan.mounts) {
      if (!m.spec) continue;
      const target = resolveSpec(rel, m.spec, fileSet);
      if (!target || target === rel) continue;
      const prefix = joinDisplayPath(local.get(m.receiver) ?? '', m.prefix ?? '');
      const known = m.prefix !== null && !scan.unknownPrefix.has(m.receiver);
      inbound.set(target, [...(inbound.get(target) ?? []), { from: rel, prefix, known }]);
    }
  }

  const prefixesOf = (file: string, depth: number): string[] => {
    const edges = inbound.get(file);
    if (!edges || depth > MAX_DEPTH) return [''];
    return [...new Set(edges.flatMap((e) => prefixesOf(e.from, depth + 1).map((p) => joinDisplayPath(p, e.prefix))))];
  };

  // A file's prefix is certain when every mount path down to it was resolved.
  const certain = (file: string, depth: number): boolean => {
    const edges = inbound.get(file);
    if (!edges || depth > MAX_DEPTH) return true;
    return edges.every((e) => e.known && certain(e.from, depth + 1));
  };

  for (const [rel, scan] of scans) {
    const local = localPrefixes(scan);
    const filePrefixes = prefixesOf(rel, 0);
    const fileCertain = certain(rel, 0);
    for (const r of scan.routes) {
      if (r.framework === 'nest') {
        routes.push({
          method: r.method, path: joinDisplayPath(nestPrefix, r.path), file: rel, line: r.line,
          framework: 'nest', mounted: !!nestPrefix,
        });
        continue;
      }
      const own = local.get(r.receiver) ?? '';
      for (const fp of filePrefixes) {
        routes.push({
          method: r.method, path: joinDisplayPath(fp, own, r.path), file: rel, line: r.line,
          framework: r.framework,
          mounted: fileCertain && !scan.unknownPrefix.has(r.receiver) && (inbound.has(rel) || own !== ''),
        });
      }
    }
  }
  return dedupe(routes);
}

function dedupe(routes: CodeRoute[]): CodeRoute[] {
  const seen = new Set<string>();
  return routes.filter((r) => {
    const key = `${r.method} ${joinRoutePath(r.path)} ${r.file}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
