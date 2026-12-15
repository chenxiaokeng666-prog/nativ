// Reads the contract side: endpoints from api_contracts.json and the Component Map table from ui_specs.md.
import fs from 'node:fs';
import { parseJsonLoose } from '../../modules/state/index.js';
import type { ContractRoute, UiEntry } from './types.js';
import { normalizeMethod } from './route-path.js';

export interface ApiContract {
  routes: ContractRoute[];
  basePath: string;
}

export type Read<T> = { ok: true; value: T } | { ok: false; reason: string };

function basePathOf(baseUrl: unknown): string {
  if (typeof baseUrl !== 'string' || !baseUrl.trim()) return '';
  if (baseUrl.startsWith('/')) return baseUrl;
  try {
    return new URL(baseUrl).pathname;
  } catch {
    return '';
  }
}

export function readApiContract(file: string): Read<ApiContract> {
  if (!fs.existsSync(file)) return { ok: false, reason: 'no API contract file' };
  const doc = parseJsonLoose<any>(fs.readFileSync(file, 'utf8'));
  if (!doc || typeof doc !== 'object') return { ok: false, reason: 'the API contract is not valid JSON' };
  const routes: ContractRoute[] = [];
  if (Array.isArray(doc.endpoints)) {
    for (const e of doc.endpoints) {
      const method = typeof e?.method === 'string' ? normalizeMethod(e.method) : null;
      if (method && typeof e.path === 'string') routes.push({ method, path: e.path, id: e.id });
    }
  }
  if (doc.paths && typeof doc.paths === 'object') {
    for (const [p, ops] of Object.entries<any>(doc.paths)) {
      for (const verb of Object.keys(ops ?? {})) {
        const method = normalizeMethod(verb);
        if (method) routes.push({ method, path: p, id: ops[verb]?.operationId });
      }
    }
  }
  return { ok: true, value: { routes, basePath: basePathOf(doc.baseUrl ?? doc.servers?.[0]?.url) } };
}

const EMPTY_CELL = /^(?:|-+|—|–|n\/a|tbd|none|todo)$/i;

function cleanCell(cell: string): string {
  return cell.trim().replace(/^\[([^\]]*)\]\([^)]*\)$/, '$1').replace(/`/g, '').trim();
}

function componentName(cell: string): string | null {
  const m = /[A-Za-z_$][\w$.]*/.exec(cell.replace(/[<>]/g, ' '));
  return m ? m[0] : null;
}

/** Rows of the `## Component Map` table that name both a component and a file. */
export function readComponentMap(file: string): Read<UiEntry[]> {
  if (!fs.existsSync(file)) return { ok: false, reason: 'no UI spec file' };
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const start = lines.findIndex((l) => /^##\s+component map\s*$/i.test(l.trim()));
  if (start < 0) return { ok: false, reason: 'the UI spec has no Component Map section' };
  const entries: UiEntry[] = [];
  let compCol = -1;
  let fileCol = -1;
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (/^#{1,2}\s/.test(line)) break;
    if (!line.startsWith('|')) continue;
    const cells = line.replace(/^\|/, '').replace(/\|$/, '').split('|').map(cleanCell);
    if (compCol < 0) {
      compCol = cells.findIndex((c) => /^component$/i.test(c));
      fileCol = cells.findIndex((c) => /^file(?: path)?$/i.test(c));
      if (compCol < 0 || fileCol < 0) {
        return { ok: false, reason: 'the Component Map has no Component or File path column' };
      }
      continue;
    }
    if (cells.every((c) => /^:?-+:?$/.test(c) || c === '')) continue;
    const comp = componentName(cells[compCol] ?? '');
    const target = (cells[fileCol] ?? '').split(/[,\s]+/)[0] ?? '';
    if (!comp || EMPTY_CELL.test(target) || /[<>{}]/.test(target)) continue;
    entries.push({ component: comp, file: target.replace(/^\.\//, ''), specLine: i + 1 });
  }
  return { ok: true, value: entries };
}
